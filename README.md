# Helpr

**Helpr** is a mobile-first service marketplace that connects **Requesters** (people who need services) with **Skilled Workers** (plumbers, electricians, repair technicians, etc.) in Pakistan.

Users can post jobs, receive bids, chat in real time, and complete jobs with ratings and reviews.

---

## 📱 Download App (APK)

👉 **Download the latest APK here:**  
https://drive.google.com/file/d/1qS972oI3o6AAfQJFwdEG-soJFCGJjA79/view?usp=sharing 
> No setup required — just install and start using.

---

## ✨ Features

### 👤 For Requesters
- Post service requests (plumbing, electrical, repairs, etc.)
- Receive bids from nearby workers
- Chat with workers before hiring
- Track active jobs
- Rate and review completed work

### 🔧 For Workers
- Browse available service requests
- Place bids on jobs
- Chat with clients
- Manage active and past jobs
- Build reputation through ratings

### 💬 Shared Features
- Secure authentication system
- Real-time chat between users
- Worker public profiles with ratings and reviews

---

## 🛠 Tech Stack

- **Mobile App:** Flutter (Dart)
- **Backend:** Node.js + Express.js
- **Database:** MySQL 8
- **Authentication:** JWT login tokens, bcrypt password hashing
- **File Uploads:** Multer
- **HTTP Client:** Flutter `http` package

---


## 🚀 About This Project

**Helpr** simplifies hiring local service providers by allowing users to post requests and receive competitive bids from nearby workers.

The platform is designed to increase transparency, reduce cost, and improve trust through ratings and direct communication.

---

## 📦 Usage

Just download the APK above and install it on your Android device.

No backend setup or configuration required for users.

---

## 🧑‍💻 Development

### Backend

```bash
cd backend
npm install
cp .env.example .env    # then fill it in; JWT_SECRET is required
npm start
```

- **New database:** run `schema.sql`. For local sample data, also run `seed.sql`.
- **Existing database:** back it up, then run the new files in `migrations/` once each, in order, before deploying. Run `.js` ones with `node`, from `backend/`.

Password reset needs the `EMAIL_*` settings. Without them it is turned off.

Tests need a throwaway MySQL server:

```bash
docker run -d --rm --name helpr-test-mysql -e MYSQL_ROOT_PASSWORD=helpr_test -p 127.0.0.1:3307:3306 mysql:8.4
npm test
```

### App

```bash
cd frontend
flutter pub get
flutter test
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000   # Android emulator + local backend
```

Without `API_BASE_URL` the app uses the hosted backend. Release builds need `android/key.properties` for signing.
