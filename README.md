# Travel-Trip-Planner-API
backend_project
# Travel & Trip Planner API

A RESTful backend service built with Node.js, Express, and MongoDB (Mongoose) following an MVC + service-layer architecture. It supports JWT authentication, role-based authorization (`admin` and `customer`), destination management with pagination/filtering/searching/sorting, personal trip and daily itinerary planning, Multer + Cloudinary image uploads, and live weather lookups via Open-Meteo.

## Tech Stack

- **Runtime & Framework:** Node.js, Express
- **Database & ODM:** MongoDB, Mongoose (with schema indexes and `populate()`)
- **Authentication & Security:** JWT (`jsonwebtoken`), password hashing (`bcryptjs`), role & ownership guards
- **File Uploads:** Multer (disk storage with MIME/extension/size checks) + Cloudinary
- **External API Client:** Axios (with configured timeouts and safe error mapping)

## Project Structure

```text
travel-planner-api/
├── config/
│   ├── axios.js
│   ├── cloudinary.js
│   └── db.js
├── controllers/
│   ├── authController.js
│   ├── destinationController.js
│   ├── tripController.js
│   └── weatherController.js
├── middleware/
│   ├── authMiddleware.js
│   ├── errorMiddleware.js
│   ├── roleMiddleware.js
│   └── uploadMiddleware.js
├── models/
│   ├── Destination.js
│   ├── Trip.js
│   └── User.js
├── routes/
│   ├── authRoutes.js
│   ├── destinationRoutes.js
│   ├── tripRoutes.js
│   └── weatherRoutes.js
├── services/
│   ├── cloudinaryService.js
│   ├── destinationService.js
│   └── weatherService.js
├── tests/
├── uploads/
├── .env
├── .env.example
├── .gitignore
├── app.js
├── package.json
├── postman_collection.json
├── server.js
└── README.md
```

## Setup & Installation

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` (or edit `.env`) and provide your MongoDB URI, JWT secret, and Cloudinary credentials:
   ```env
   PORT=5000
   NODE_ENV=development
   MONGODB_URI=mongodb://127.0.0.1:27017/travel-planner-api

   JWT_SECRET=replace-with-a-strong-random-jwt-secret
   JWT_EXPIRES_IN=7d
   ADMIN_REGISTRATION_SECRET=replace-with-a-long-random-admin-secret

   CLOUDINARY_CLOUD_NAME=your_cloud_name
   CLOUDINARY_API_KEY=your_api_key
   CLOUDINARY_API_SECRET=your_api_secret

   OPEN_METEO_GEOCODING_URL=https://geocoding-api.open-meteo.com/v1/search
   OPEN_METEO_WEATHER_URL=https://api.open-meteo.com/v1/forecast
   WEATHER_API_TIMEOUT_MS=5000
   ```

3. **Run the server:**
   - Development (with nodemon): `npm run dev`
   - Production: `npm start`
   - Run automated tests: `npm test`

4. **Creating an Admin User:**
   Public registration (`POST /api/auth/register`) always creates `customer` accounts for security. To promote a user to `admin` for destination management, update their `role` in MongoDB:
   ```js
   db.users.updateOne({ email: "admin@example.com" }, { $set: { role: "admin" } })
   ```
   Alternatively, create an administrator through `POST /api/auth/admin/register` using the configured `ADMIN_REGISTRATION_SECRET`:
   ```json
   {
     "name": "Admin User",
     "email": "admin@example.com",
     "password": "adminpassword",
     "adminSecret": "replace-with-a-long-random-admin-secret"
   }
   ```

## API Endpoints

### Authentication & Profile

| Method | Endpoint | Description | Access |
| ------ | -------- | ----------- | ------ |
| `POST` | `/api/auth/register` | Register a new customer | Public |
| `POST` | `/api/auth/login` | Login and obtain JWT | Public |
| `POST` | `/api/auth/admin/register` | Register an admin using `ADMIN_REGISTRATION_SECRET` | Public, secret protected |
| `POST` | `/api/auth/admin/login` | Login an admin account | Public |
| `GET` | `/api/profile` | Get authenticated user profile | Authenticated |
| `PUT` | `/api/profile` | Update own profile (`name`, `email`, `password`) | Authenticated |
| `POST` | `/api/profile/image` | Upload profile image (`image` form-data field) | Authenticated |

### Destinations

| Method | Endpoint | Description | Access |
| ------ | -------- | ----------- | ------ |
| `GET` | `/api/destinations` | List destinations with pagination, filter, search, sort | Public |
| `GET` | `/api/destinations/:id` | Get single destination details | Public |
| `POST` | `/api/destinations` | Create destination | Admin |
| `PUT` | `/api/destinations/:id` | Update destination | Admin |
| `DELETE` | `/api/destinations/:id` | Delete destination | Admin |
| `POST` | `/api/destinations/:id/images` | Upload multiple images (`images` form-data field) | Admin |

**Destination Query Parameters (`GET /api/destinations`):**
- `page` (default `1`), `limit` (default `10`, max `100`)
- `category`: `beach` | `mountain` | `historical` | `adventure` | `city`
- `country`: case-insensitive country filter (e.g., `India`)
- `minBudget`, `maxBudget`: non-negative numeric bounds on `estimatedBudget`
- `search`: searches destination `name` or `country`
- `sortBy`: allow-listed (`name`, `estimatedBudget`, `createdAt`)
- `order`: `asc` | `desc`

### Trips & Itineraries

| Method | Endpoint | Description | Access |
| ------ | -------- | ----------- | ------ |
| `POST` | `/api/trips` | Create a trip | Customer / Admin |
| `GET` | `/api/trips` | Get own trips (Admins see all trips) | Customer / Admin |
| `GET` | `/api/trips/:id` | Get trip details with populated user & destination | Owner / Admin |
| `PUT` | `/api/trips/:id` | Update trip details | Owner / Admin |
| `DELETE` | `/api/trips/:id` | Delete trip | Owner / Admin |
| `POST` | `/api/trips/:id/itinerary` | Add an itinerary item | Owner / Admin |
| `PUT` | `/api/trips/:id/itinerary/:itemId` | Update an itinerary item | Owner / Admin |
| `DELETE` | `/api/trips/:id/itinerary/:itemId` | Delete an itinerary item | Owner / Admin |

### Weather

| Method | Endpoint | Description | Access |
| ------ | -------- | ----------- | ------ |
| `GET` | `/api/weather?city=Darjeeling` | Fetch current weather via Open-Meteo | Authenticated |

Example weather response:
```json
{
  "success": true,
  "message": "Weather fetched successfully",
  "data": {
    "location": {
      "name": "Darjeeling",
      "country": "India",
      "latitude": 27.041,
      "longitude": 88.2663
    },
    "current": {
      "temperature_2m": 18.5,
      "relative_humidity_2m": 65,
      "wind_speed_10m": 8.2,
      "weather_code": 2,
      "condition": "Partly cloudy"
    }
  }
}
```

## Database Indexes

- **Destination:** `name`, `country`, `category`, `estimatedBudget`
- **Trip:** `user_id`, `destination_id`
- **User:** unique `email`

## Error Response Format

All validation, authentication, authorization, upload, and external API errors return a consistent JSON structure without leaking internal stack traces or third-party error payloads:
```json
{
  "success": false,
  "message": "Descriptive error message"
}
```

## Postman Collection

Import [postman_collection.json](./postman_collection.json) into Postman to test all endpoints with pre-configured variables and token auto-capture scripts.
