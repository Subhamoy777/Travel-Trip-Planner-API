const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key';
process.env.JWT_EXPIRES_IN = '1h';
process.env.ADMIN_REGISTRATION_SECRET = 'test-admin-registration-secret';
process.env.CLOUDINARY_CLOUD_NAME = 'test_cloud';
process.env.CLOUDINARY_API_KEY = 'test_api_key';
process.env.CLOUDINARY_API_SECRET = 'test_api_secret';

const User = require('../models/User');
const Destination = require('../models/Destination');
const Trip = require('../models/Trip');
const { cloudinary } = require('../config/cloudinary');
const { geocodingClient, weatherClient, requestTimeout } = require('../config/axios');
const app = require('../app');

// In-memory store backing Mongoose models so full HTTP stack runs without external MongoDB
const store = {
  users: [],
  destinations: [],
  trips: [],
};

const matchesFilter = (doc, filter = {}) => {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === '$or') {
      const anyMatched = condition.some((subFilter) => matchesFilter(doc, subFilter));
      if (!anyMatched) return false;
      continue;
    }

    const val = doc[key];
    if (condition instanceof RegExp) {
      if (typeof val !== 'string' || !condition.test(val)) return false;
      continue;
    }

    if (condition && typeof condition === 'object' && !Array.isArray(condition) && !(condition instanceof mongoose.Types.ObjectId)) {
      if ('$gte' in condition && !(val >= condition.$gte)) return false;
      if ('$lte' in condition && !(val <= condition.$lte)) return false;
      continue;
    }

    const expected = condition instanceof mongoose.Types.ObjectId ? condition.toString() : condition;
    const actual = val instanceof mongoose.Types.ObjectId ? val.toString() : val;
    if (actual !== expected) return false;
  }
  return true;
};

const createQuery = (items, single = false) => {
  let result = [...items];
  let sortSpec = null;
  let skipCount = 0;
  let limitCount = null;
  let populateSpecs = [];
  let selectStr = '';

  const resolveItem = (doc) => {
    if (!doc) return null;
    const plain = typeof doc.toObject === 'function' ? doc : doc;
    if (populateSpecs.length > 0 && typeof doc.populate === 'function') {
      for (const spec of populateSpecs) {
        const pathName = typeof spec === 'string' ? spec : spec.path;
        const selectFields = typeof spec === 'object' ? spec.select : null;
        if (pathName === 'destination_id') {
          const foundDest = store.destinations.find(
            (d) => d._id.toString() === doc.destination_id.toString()
          );
          if (foundDest) doc.destination_id = foundDest;
        }
        if (pathName === 'user_id') {
          const foundUser = store.users.find(
            (u) => u._id.toString() === doc.user_id.toString()
          );
          if (foundUser) {
            if (selectFields) {
              const allowed = selectFields.split(/\s+/);
              const subset = { _id: foundUser._id };
              for (const f of allowed) subset[f] = foundUser[f];
              doc.user_id = subset;
            } else {
              doc.user_id = foundUser.toJSON();
            }
          }
        }
      }
    }
    if (!selectStr.includes('+password') && typeof doc.toJSON === 'function') {
      // keep model instance so methods like comparePassword work if needed
    }
    return plain;
  };

  const queryObj = {
    select(str) {
      selectStr = str || '';
      return queryObj;
    },
    sort(spec) {
      sortSpec = spec;
      return queryObj;
    },
    skip(n) {
      skipCount = n;
      return queryObj;
    },
    limit(n) {
      limitCount = n;
      return queryObj;
    },
    populate(spec) {
      populateSpecs.push(spec);
      return queryObj;
    },
    async exec() {
      if (single) {
        return resolveItem(result[0] || null);
      }
      if (sortSpec) {
        const [[field, dir]] = Object.entries(sortSpec);
        result.sort((a, b) => {
          const av = a[field];
          const bv = b[field];
          if (av < bv) return -1 * dir;
          if (av > bv) return 1 * dir;
          return 0;
        });
      }
      if (skipCount > 0) result = result.slice(skipCount);
      if (limitCount !== null) result = result.slice(0, limitCount);
      return result.map(resolveItem);
    },
    then(resolve, reject) {
      return queryObj.exec().then(resolve, reject);
    },
  };

  return queryObj;
};

const attachDocMethods = (collectionName, doc) => {
  doc.save = async () => {
    const err = doc.validateSync();
    if (err) throw err;

    if (collectionName === 'users' && doc.isModified('password')) {
      const salt = await bcrypt.genSalt(10);
      doc.password = await bcrypt.hash(doc.password, salt);
    }

    doc.updatedAt = new Date();
    if (!doc.createdAt) doc.createdAt = new Date();

    const idx = store[collectionName].findIndex(
      (item) => item._id.toString() === doc._id.toString()
    );
    if (idx === -1) {
      store[collectionName].push(doc);
    } else {
      store[collectionName][idx] = doc;
    }
    return doc;
  };

  doc.deleteOne = async () => {
    store[collectionName] = store[collectionName].filter(
      (item) => item._id.toString() !== doc._id.toString()
    );
    return { deletedCount: 1 };
  };

  if (collectionName === 'trips') {
    const baseToJSON = doc.toJSON.bind(doc);
    doc.populate = async (specs) => {
      const list = Array.isArray(specs) ? specs : [specs];
      const clone = { ...baseToJSON() };
      for (const spec of list) {
        const p = typeof spec === 'string' ? spec : spec.path;
        if (p === 'destination_id') {
          const d = store.destinations.find(
            (dest) => dest._id.toString() === doc.destination_id.toString()
          );
          if (d) clone.destination_id = d.toJSON();
        }
        if (p === 'user_id') {
          const u = store.users.find(
            (usr) => usr._id.toString() === doc.user_id.toString()
          );
          if (u) {
            clone.user_id = {
              _id: u._id,
              name: u.name,
              email: u.email,
              role: u.role,
              profileImage: u.profileImage,
            };
          }
        }
      }
      doc._populatedSnapshot = clone;
      doc.toJSON = () => clone;
      return doc;
    };
  }

  return doc;
};

const installModelMocks = () => {
  const setupModel = (Model, collectionName) => {
    Model.find = (filter = {}) => {
      const matched = store[collectionName].filter((d) => matchesFilter(d, filter));
      return createQuery(matched, false);
    };
    Model.findOne = (filter = {}) => {
      const matched = store[collectionName].filter((d) => matchesFilter(d, filter));
      return createQuery(matched, true);
    };
    Model.findById = (id) => {
      const matched = store[collectionName].filter(
        (d) => d._id.toString() === String(id)
      );
      return createQuery(matched, true);
    };
    Model.countDocuments = async (filter = {}) =>
      store[collectionName].filter((d) => matchesFilter(d, filter)).length;
    Model.create = async (data) => {
      const doc = new Model(data);
      attachDocMethods(collectionName, doc);
      await doc.save();
      return doc;
    };
    Model.findByIdAndUpdate = async (id, update, options = {}) => {
      const doc = store[collectionName].find((d) => d._id.toString() === String(id));
      if (!doc) return null;

      if (update.$push && update.$push.images && update.$push.images.$each) {
        doc.images.push(...update.$push.images.$each);
      } else {
        Object.assign(doc, update);
      }

      if (options.runValidators) {
        const err = doc.validateSync();
        if (err) throw err;
      }

      doc.updatedAt = new Date();
      return doc;
    };
    Model.findByIdAndDelete = async (id) => {
      const idx = store[collectionName].findIndex((d) => d._id.toString() === String(id));
      if (idx === -1) return null;
      const [removed] = store[collectionName].splice(idx, 1);
      return removed;
    };
  };

  setupModel(User, 'users');
  setupModel(Destination, 'destinations');
  setupModel(Trip, 'trips');
};

let customerToken;
let secondCustomerToken;
let adminToken;
let destinationId;
let secondDestinationId;
let tripId;
let itineraryItemId;

const apiRequest = async (endpoint, options = {}) => {
  const { method = 'GET', body, token, headers = {} } = options;
  const reqHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    reqHeaders[k.toLowerCase()] = v;
  }
  if (token) reqHeaders.authorization = `Bearer ${token}`;

  let rawBuffer = Buffer.alloc(0);
  if (body instanceof FormData) {
    const webReq = new Request(`http://localhost/api${endpoint}`, { method, body });
    reqHeaders['content-type'] = webReq.headers.get('content-type');
    rawBuffer = Buffer.from(await webReq.arrayBuffer());
    reqHeaders['content-length'] = String(rawBuffer.length);
  } else if (body !== undefined && typeof body === 'object') {
    reqHeaders['content-type'] = 'application/json';
    rawBuffer = Buffer.from(JSON.stringify(body), 'utf8');
    reqHeaders['content-length'] = String(rawBuffer.length);
  }

  return new Promise((resolve, reject) => {
    const req = new PassThrough();
    req.url = `/api${endpoint}`;
    req.originalUrl = `/api${endpoint}`;
    req.method = method;
    req.headers = reqHeaders;
    req.socket = { remoteAddress: '127.0.0.1' };
    req.connection = req.socket;
    if (rawBuffer.length > 0) {
      req.push(rawBuffer);
    }
    req.push(null);

    const chunks = [];
    const res = new http.ServerResponse(req);
    res.write = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    };
    res.end = (chunk, encoding, cb) => {
      if (chunk && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      if (typeof chunk === 'function') chunk();
      else if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();

      const rawText = Buffer.concat(chunks).toString('utf8');
      try {
        resolve({ status: res.statusCode, data: rawText ? JSON.parse(rawText) : null });
      } catch {
        resolve({ status: res.statusCode, data: rawText });
      }
      return res;
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });
  });
};

test.before(async () => {
  installModelMocks();

  // Mock Cloudinary uploader
  let uploadCounter = 0;
  cloudinary.uploader.upload = async (filePath, opts) => {
    uploadCounter += 1;
    assert.ok(fs.existsSync(filePath), 'Multer must write temp file before Cloudinary upload');
    return {
      secure_url: `https://res.cloudinary.com/test_cloud/image/upload/v1/${opts.folder}/img-${uploadCounter}.png`,
      public_id: `${opts.folder}/img-${uploadCounter}`,
    };
  };
});

test('Schema indexes and Axios timeout are configured', () => {
  const destIndexes = Destination.schema.indexes().map((idx) => Object.keys(idx[0])[0]);
  assert.ok(destIndexes.includes('name'));
  assert.ok(destIndexes.includes('country'));
  assert.ok(destIndexes.includes('category'));
  assert.ok(destIndexes.includes('estimatedBudget'));

  const tripIndexes = Trip.schema.indexes().map((idx) => Object.keys(idx[0])[0]);
  assert.ok(tripIndexes.includes('user_id'));
  assert.ok(tripIndexes.includes('destination_id'));

  assert.equal(requestTimeout, 5000);
});

test('Auth & Profile flow: register, login, profile read/update, image upload', async () => {
  // Register customer 1 (attempting to pass role: admin should be ignored)
  const regRes = await apiRequest('/auth/register', {
    method: 'POST',
    body: {
      name: 'Alice Traveler',
      email: 'alice@example.com',
      password: 'password123',
      role: 'admin',
    },
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.data.success, true);
  assert.equal(regRes.data.data.user.role, 'customer');
  assert.equal(regRes.data.data.user.password, undefined);
  customerToken = regRes.data.data.token;

  // Duplicate email rejected
  const dupRes = await apiRequest('/auth/register', {
    method: 'POST',
    body: { name: 'Alice Two', email: 'alice@example.com', password: 'password123' },
  });
  assert.equal(dupRes.status, 409);

  // Register second customer
  const regTwo = await apiRequest('/auth/register', {
    method: 'POST',
    body: { name: 'Bob Explorer', email: 'bob@example.com', password: 'password123' },
  });
  assert.equal(regTwo.status, 201);
  secondCustomerToken = regTwo.data.data.token;

  // Register admin with the protected registration route
  const adminRegister = await apiRequest('/auth/admin/register', {
    method: 'POST',
    body: {
      name: 'Admin User',
      email: 'admin@example.com',
      password: 'adminpassword',
      adminSecret: 'test-admin-registration-secret',
    },
  });
  assert.equal(adminRegister.status, 201);
  assert.equal(adminRegister.data.data.user.role, 'admin');

  // Wrong admin registration secret is rejected
  const badAdminRegister = await apiRequest('/auth/admin/register', {
    method: 'POST',
    body: {
      name: 'Other Admin',
      email: 'other-admin@example.com',
      password: 'adminpassword',
      adminSecret: 'wrong-secret',
    },
  });
  assert.equal(badAdminRegister.status, 403);

  // Login with the dedicated admin route
  const adminLogin = await apiRequest('/auth/admin/login', {
    method: 'POST',
    body: { email: 'admin@example.com', password: 'adminpassword' },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.data.user.role, 'admin');
  adminToken = adminLogin.data.data.token;

  // Customer login
  const custLogin = await apiRequest('/auth/login', {
    method: 'POST',
    body: { email: 'alice@example.com', password: 'password123' },
  });
  assert.equal(custLogin.status, 200);

  // Wrong password -> 401
  const badPassLogin = await apiRequest('/auth/login', {
    method: 'POST',
    body: { email: 'alice@example.com', password: 'wrongpassword' },
  });
  assert.equal(badPassLogin.status, 401);

  // Unauthenticated / invalid token / 404 route checks
  const noAuthProfile = await apiRequest('/profile');
  assert.equal(noAuthProfile.status, 401);
  const badJwtProfile = await apiRequest('/profile', { token: 'invalid.jwt.token' });
  assert.equal(badJwtProfile.status, 401);
  const unknownRoute = await apiRequest('/non-existent-endpoint');
  assert.equal(unknownRoute.status, 404);
  assert.equal(unknownRoute.data.success, false);

  // Inactive user rejected
  const inactiveUser = await User.create({
    name: 'Inactive User',
    email: 'inactive@example.com',
    password: 'password123',
    status: 'inactive',
  });
  const inactiveLogin = await apiRequest('/auth/login', {
    method: 'POST',
    body: { email: inactiveUser.email, password: 'password123' },
  });
  assert.equal(inactiveLogin.status, 403);

  // Get & update profile (name + password)
  const profileRes = await apiRequest('/profile', { token: customerToken });
  assert.equal(profileRes.status, 200);
  assert.equal(profileRes.data.data.email, 'alice@example.com');

  const emailConflictRes = await apiRequest('/profile', {
    method: 'PUT',
    token: customerToken,
    body: { email: 'bob@example.com' },
  });
  assert.equal(emailConflictRes.status, 409);

  const updateRes = await apiRequest('/profile', {
    method: 'PUT',
    token: customerToken,
    body: { name: 'Alice Updated', password: 'newpassword123' },
  });
  assert.equal(updateRes.status, 200);
  assert.equal(updateRes.data.data.name, 'Alice Updated');
  assert.equal(updateRes.data.data.password, undefined);

  const reLogin = await apiRequest('/auth/login', {
    method: 'POST',
    body: { email: 'alice@example.com', password: 'newpassword123' },
  });
  assert.equal(reLogin.status, 200);
  customerToken = reLogin.data.data.token;

  // Missing file on profile image upload -> 400
  const missingImgRes = await apiRequest('/profile/image', {
    method: 'POST',
    token: customerToken,
  });
  assert.equal(missingImgRes.status, 400);

  // Upload profile image (PNG)
  const form = new FormData();
  form.append('image', new Blob([Buffer.from([137, 80, 78, 71])], { type: 'image/png' }), 'avatar.png');
  const imgRes = await apiRequest('/profile/image', {
    method: 'POST',
    token: customerToken,
    body: form,
  });
  assert.equal(imgRes.status, 200);
  assert.match(imgRes.data.data.profileImage, /^https:\/\/res\.cloudinary\.com\//);
});

test('Destinations CRUD, role authorization, image uploads, pagination, filter, search, sort', async () => {
  // Customer cannot create destination
  const forbiddenCreate = await apiRequest('/destinations', {
    method: 'POST',
    token: customerToken,
    body: {
      name: 'Unauthorized Place',
      country: 'India',
      description: 'Should fail',
      category: 'mountain',
      estimatedBudget: 10000,
      latitude: 27.0,
      longitude: 88.2,
    },
  });
  assert.equal(forbiddenCreate.status, 403);

  // Admin creates destination 1
  const dest1 = await apiRequest('/destinations', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Darjeeling',
      country: 'India',
      state: 'West Bengal',
      description: 'Himalayan hill station with tea gardens',
      category: 'mountain',
      estimatedBudget: 15000,
      bestSeason: 'Oct-Dec',
      latitude: 27.041,
      longitude: 88.2663,
    },
  });
  assert.equal(dest1.status, 201);
  destinationId = dest1.data.data._id;

  // Admin creates destination 2 and 3 for pagination/filtering/sorting tests
  const dest2 = await apiRequest('/destinations', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Goa',
      country: 'India',
      state: 'Goa',
      description: 'Famous coastal beach destination',
      category: 'beach',
      estimatedBudget: 20000,
      bestSeason: 'Nov-Feb',
      latitude: 15.2993,
      longitude: 74.124,
    },
  });
  assert.equal(dest2.status, 201);
  secondDestinationId = dest2.data.data._id;

  await apiRequest('/destinations', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Manali',
      country: 'India',
      state: 'Himachal Pradesh',
      description: 'Mountain valley adventure hub',
      category: 'mountain',
      estimatedBudget: 12000,
      latitude: 32.2432,
      longitude: 77.1892,
    },
  });

  // Upload invalid file type rejected
  const badForm = new FormData();
  badForm.append('images', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
  const badUpload = await apiRequest(`/destinations/${destinationId}/images`, {
    method: 'POST',
    token: adminToken,
    body: badForm,
  });
  assert.equal(badUpload.status, 400);

  // Upload multiple valid images
  const goodForm = new FormData();
  goodForm.append('images', new Blob([Buffer.from([137, 80, 78, 71])], { type: 'image/png' }), 'hill1.png');
  goodForm.append('images', new Blob([Buffer.from([137, 80, 78, 71])], { type: 'image/jpeg' }), 'hill2.jpg');
  const uploadRes = await apiRequest(`/destinations/${destinationId}/images`, {
    method: 'POST',
    token: adminToken,
    body: goodForm,
  });
  assert.equal(uploadRes.status, 200);
  assert.equal(uploadRes.data.data.images.length, 2);
  assert.ok(uploadRes.data.data.images.every((url) => url.startsWith('https://res.cloudinary.com/')));

  // Verify temp upload files were cleaned up
  const leftoverFiles = fs
    .readdirSync(path.join(__dirname, '..', 'uploads'))
    .filter((name) => name !== '.gitkeep');
  assert.equal(leftoverFiles.length, 0);

  // Destination details & invalid ID check
  const detailsRes = await apiRequest(`/destinations/${destinationId}`);
  assert.equal(detailsRes.status, 200);
  assert.equal(detailsRes.data.data.name, 'Darjeeling');

  const badIdRes = await apiRequest('/destinations/not-an-objectid');
  assert.equal(badIdRes.status, 400);

  // Pagination
  const pageRes = await apiRequest('/destinations?page=1&limit=2');
  assert.equal(pageRes.status, 200);
  assert.equal(pageRes.data.data.length, 2);
  assert.equal(pageRes.data.pagination.total, 3);
  assert.equal(pageRes.data.pagination.totalPages, 2);

  // Filter by category, country, budget, search, sort
  const mountainRes = await apiRequest('/destinations?category=mountain&sortBy=estimatedBudget&order=asc');
  assert.equal(mountainRes.status, 200);
  assert.equal(mountainRes.data.data.length, 2);
  assert.equal(mountainRes.data.data[0].name, 'Manali');
  assert.equal(mountainRes.data.data[1].name, 'Darjeeling');

  const budgetRes = await apiRequest('/destinations?country=India&minBudget=14000&maxBudget=22000');
  assert.equal(budgetRes.status, 200);
  assert.equal(budgetRes.data.data.length, 2);

  const searchRes = await apiRequest('/destinations?search=Darjeeling');
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.data.length, 1);
  assert.equal(searchRes.data.data[0].name, 'Darjeeling');

  // Disallow arbitrary sort field (including prototype properties) and invalid query params
  for (const badField of ['__proto__', 'constructor', 'toString', 'secretField']) {
    const badSort = await apiRequest(`/destinations?sortBy=${badField}`);
    assert.equal(badSort.status, 400);
  }
  assert.equal((await apiRequest('/destinations?order=sideways')).status, 400);
  assert.equal((await apiRequest('/destinations?page=0')).status, 400);
  assert.equal((await apiRequest('/destinations?limit=abc')).status, 400);
  assert.equal((await apiRequest('/destinations?category=space')).status, 400);
  assert.equal((await apiRequest('/destinations?minBudget=25000&maxBudget=5000')).status, 400);

  // Customer cannot upload destination images
  const custUploadForm = new FormData();
  custUploadForm.append('images', new Blob([Buffer.from([137, 80, 78, 71])], { type: 'image/png' }), 'x.png');
  const custUploadRes = await apiRequest(`/destinations/${destinationId}/images`, {
    method: 'POST',
    token: customerToken,
    body: custUploadForm,
  });
  assert.equal(custUploadRes.status, 403);

  // Sort by name descending
  const nameSortRes = await apiRequest('/destinations?sortBy=name&order=desc');
  assert.equal(nameSortRes.status, 200);
  assert.equal(nameSortRes.data.data[0].name, 'Manali');

  // Update destination as admin
  const updateDest = await apiRequest(`/destinations/${secondDestinationId}`, {
    method: 'PUT',
    token: adminToken,
    body: { estimatedBudget: 21000 },
  });
  assert.equal(updateDest.status, 200);
  assert.equal(updateDest.data.data.estimatedBudget, 21000);
});

test('Trips & Itinerary CRUD, validation, population, and ownership enforcement', async () => {
  // Invalid destination ID rejected
  const invalidDestTrip = await apiRequest('/trips', {
    method: 'POST',
    token: customerToken,
    body: {
      title: 'Bad Dest Trip',
      destination_id: 'bad-id',
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      numberOfTravelers: 2,
      estimatedBudget: 10000,
    },
  });
  assert.equal(invalidDestTrip.status, 400);

  // Non-existent destination ID rejected
  const missingDestTrip = await apiRequest('/trips', {
    method: 'POST',
    token: customerToken,
    body: {
      title: 'Missing Dest Trip',
      destination_id: new mongoose.Types.ObjectId().toString(),
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      numberOfTravelers: 2,
      estimatedBudget: 10000,
    },
  });
  assert.equal(missingDestTrip.status, 404);

  // End date earlier than start date rejected
  const badDatesTrip = await apiRequest('/trips', {
    method: 'POST',
    token: customerToken,
    body: {
      title: 'Invalid Dates Trip',
      destination_id: destinationId,
      startDate: '2026-12-15',
      endDate: '2026-12-10',
      numberOfTravelers: 2,
      estimatedBudget: 10000,
    },
  });
  assert.equal(badDatesTrip.status, 400);

  // Valid trip creation (even if spoofed user_id is sent, authenticated user owns it)
  const spoofedUserId = new mongoose.Types.ObjectId().toString();
  const createTripRes = await apiRequest('/trips', {
    method: 'POST',
    token: customerToken,
    body: {
      user_id: spoofedUserId,
      title: 'Darjeeling Winter Trip',
      destination_id: destinationId,
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      numberOfTravelers: 2,
      estimatedBudget: 18000,
    },
  });
  assert.equal(createTripRes.status, 201);
  tripId = createTripRes.data.data._id;
  assert.notEqual(createTripRes.data.data.user_id._id, spoofedUserId);
  assert.equal(createTripRes.data.data.user_id.email, 'alice@example.com');
  assert.equal(createTripRes.data.data.destination_id.name, 'Darjeeling');

  // Retrieve personal trips (customer 2 sees 0, customer 1 sees 1, admin sees all)
  const bobTrips = await apiRequest('/trips', { token: secondCustomerToken });
  assert.equal(bobTrips.status, 200);
  assert.equal(bobTrips.data.data.length, 0);

  const aliceTrips = await apiRequest('/trips', { token: customerToken });
  assert.equal(aliceTrips.status, 200);
  assert.equal(aliceTrips.data.data.length, 1);

  // Another customer cannot access, update, delete, or modify itinerary on Alice's trip
  const bobAccess = await apiRequest(`/trips/${tripId}`, { token: secondCustomerToken });
  assert.equal(bobAccess.status, 403);

  const bobUpdate = await apiRequest(`/trips/${tripId}`, {
    method: 'PUT',
    token: secondCustomerToken,
    body: { title: 'Hijacked Trip' },
  });
  assert.equal(bobUpdate.status, 403);

  const bobDelete = await apiRequest(`/trips/${tripId}`, {
    method: 'DELETE',
    token: secondCustomerToken,
  });
  assert.equal(bobDelete.status, 403);

  const bobAddItem = await apiRequest(`/trips/${tripId}/itinerary`, {
    method: 'POST',
    token: secondCustomerToken,
    body: { day: 1, date: '2026-12-10', title: 'Hijack', description: 'Nope' },
  });
  assert.equal(bobAddItem.status, 403);

  // Owner can view populated single trip
  const aliceSingleTrip = await apiRequest(`/trips/${tripId}`, { token: customerToken });
  assert.equal(aliceSingleTrip.status, 200);
  assert.equal(aliceSingleTrip.data.data.destination_id.name, 'Darjeeling');
  assert.equal(aliceSingleTrip.data.data.user_id.password, undefined);

  // Admin can access all trips
  const adminTrips = await apiRequest('/trips', { token: adminToken });
  assert.equal(adminTrips.status, 200);
  assert.equal(adminTrips.data.data.length, 1);

  // Update trip
  const updateTripRes = await apiRequest(`/trips/${tripId}`, {
    method: 'PUT',
    token: customerToken,
    body: { numberOfTravelers: 3, estimatedBudget: 24000 },
  });
  assert.equal(updateTripRes.status, 200);
  assert.equal(updateTripRes.data.data.numberOfTravelers, 3);

  // Add itinerary item outside trip dates -> 400
  const outsideDateRes = await apiRequest(`/trips/${tripId}/itinerary`, {
    method: 'POST',
    token: customerToken,
    body: {
      day: 1,
      date: '2026-12-20',
      title: 'Late Activity',
      description: 'Outside trip window',
    },
  });
  assert.equal(outsideDateRes.status, 400);

  // Add itinerary item with invalid day number -> 400
  const invalidDayRes = await apiRequest(`/trips/${tripId}/itinerary`, {
    method: 'POST',
    token: customerToken,
    body: {
      day: 10,
      date: '2026-12-10',
      title: 'Day Overflow',
      description: 'Exceeds trip duration',
    },
  });
  assert.equal(invalidDayRes.status, 400);

  // Add valid itinerary item
  const addItemRes = await apiRequest(`/trips/${tripId}/itinerary`, {
    method: 'POST',
    token: customerToken,
    body: {
      day: 1,
      date: '2026-12-10',
      title: 'Visit Tiger Hill',
      description: 'Visit the sunrise viewpoint',
      notes: 'Leave early in the morning',
    },
  });
  assert.equal(addItemRes.status, 201);
  assert.equal(addItemRes.data.data.itinerary.length, 1);
  itineraryItemId = addItemRes.data.data.itinerary[0]._id;

  // Update itinerary item
  const updateItemRes = await apiRequest(`/trips/${tripId}/itinerary/${itineraryItemId}`, {
    method: 'PUT',
    token: customerToken,
    body: { notes: 'Leave at 4:30 AM' },
  });
  assert.equal(updateItemRes.status, 200);
  assert.equal(updateItemRes.data.data.itinerary[0].notes, 'Leave at 4:30 AM');

  // Updating trip dates so existing itinerary falls outside range -> 400
  const conflictTripDate = await apiRequest(`/trips/${tripId}`, {
    method: 'PUT',
    token: customerToken,
    body: { startDate: '2026-12-11', endDate: '2026-12-12' },
  });
  assert.equal(conflictTripDate.status, 400);

  // Delete itinerary item
  const delItemRes = await apiRequest(`/trips/${tripId}/itinerary/${itineraryItemId}`, {
    method: 'DELETE',
    token: customerToken,
  });
  assert.equal(delItemRes.status, 200);
  assert.equal(delItemRes.data.data.itinerary.length, 0);

  // Delete trip and destination
  const delTripRes = await apiRequest(`/trips/${tripId}`, {
    method: 'DELETE',
    token: customerToken,
  });
  assert.equal(delTripRes.status, 200);

  const delDestRes = await apiRequest(`/destinations/${secondDestinationId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delDestRes.status, 200);
});

test('Weather API integration and external error handling', async () => {
  // Unauthenticated request rejected
  const unauthRes = await apiRequest('/weather?city=Darjeeling');
  assert.equal(unauthRes.status, 401);

  // Valid weather lookup
  geocodingClient.get = async (_url, { params }) => {
    if (params.name === 'InvalidCityXYZ') {
      return { data: {} };
    }
    if (params.name === 'TimeoutCity') {
      const err = new Error('timeout of 5000ms exceeded');
      err.code = 'ECONNABORTED';
      throw err;
    }
    if (params.name === 'ServerErrorCity') {
      const err = new Error('Request failed with status code 500');
      err.response = { status: 500, data: { reason: 'Internal secret stack trace' } };
      throw err;
    }
    if (params.name === 'NetworkDownCity') {
      const err = new Error('getaddrinfo ENOTFOUND');
      err.request = {};
      throw err;
    }
    return {
      data: {
        results: [
          {
            name: 'Darjeeling',
            country: 'India',
            latitude: 27.041,
            longitude: 88.2663,
          },
        ],
      },
    };
  };

  weatherClient.get = async () => ({
    data: {
      current: {
        temperature_2m: 18.5,
        relative_humidity_2m: 65,
        wind_speed_10m: 8.2,
        weather_code: 2,
      },
    },
  });

  const okWeather = await apiRequest('/weather?city=Darjeeling', { token: customerToken });
  assert.equal(okWeather.status, 200);
  assert.equal(okWeather.data.success, true);
  assert.equal(okWeather.data.data.location.name, 'Darjeeling');
  assert.equal(okWeather.data.data.current.temperature_2m, 18.5);
  assert.equal(okWeather.data.data.current.condition, 'Partly cloudy');

  // Invalid city name -> 404
  const notFoundWeather = await apiRequest('/weather?city=InvalidCityXYZ', {
    token: customerToken,
  });
  assert.equal(notFoundWeather.status, 404);

  // Timeout -> 504
  const timeoutWeather = await apiRequest('/weather?city=TimeoutCity', {
    token: customerToken,
  });
  assert.equal(timeoutWeather.status, 504);

  // External 500 -> 502 without leaking upstream error text
  const serverErrWeather = await apiRequest('/weather?city=ServerErrorCity', {
    token: customerToken,
  });
  assert.equal(serverErrWeather.status, 502);
  assert.equal(serverErrWeather.data.message.includes('Internal secret stack trace'), false);

  // Network failure -> 503
  const networkErrWeather = await apiRequest('/weather?city=NetworkDownCity', {
    token: customerToken,
  });
  assert.equal(networkErrWeather.status, 503);
});
