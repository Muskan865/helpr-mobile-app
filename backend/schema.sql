-- Tables for a new, empty Helpr database (MySQL 8).
-- Reconstructed from the queries in this repo. For an existing database, run
-- the files in migrations/ instead.

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  contact_number VARCHAR(20) NOT NULL UNIQUE,
  email VARCHAR(255) NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL,
  profile_picture LONGBLOB NULL,
  avg_rating DECIMAL(3,2) NOT NULL DEFAULT 0,
  password_reset_code VARCHAR(10) NULL,
  password_reset_expires_at DATETIME NULL,
  password_reset_used TINYINT(1) NOT NULL DEFAULT 0,
  password_reset_attempts INT NOT NULL DEFAULT 0
);

CREATE TABLE worker (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  profession VARCHAR(50) NOT NULL,
  skills VARCHAR(500) NOT NULL,
  experience_years INT NOT NULL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE service_request (
  id INT AUTO_INCREMENT PRIMARY KEY,
  requester_id INT NOT NULL,
  service_type VARCHAR(50) NOT NULL,
  description TEXT NOT NULL,
  date DATE NOT NULL,
  time TIME NOT NULL,
  location VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  KEY idx_service_request_status (status),
  FOREIGN KEY (requester_id) REFERENCES users(id)
);

-- bid.worker_id and job.worker_id hold worker.id, not users.id
CREATE TABLE bid (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  worker_id INT NOT NULL,
  bid_amount DECIMAL(10,2) NOT NULL,
  bid_date DATE NOT NULL,
  bid_time TIME NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  FOREIGN KEY (request_id) REFERENCES service_request(id),
  FOREIGN KEY (worker_id) REFERENCES worker(id)
);

CREATE TABLE job (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  worker_id INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'arriving',
  FOREIGN KEY (request_id) REFERENCES service_request(id),
  FOREIGN KEY (worker_id) REFERENCES worker(id)
);

CREATE TABLE message (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  sender_id INT NOT NULL,
  content TEXT NOT NULL,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (job_id) REFERENCES job(id),
  FOREIGN KEY (sender_id) REFERENCES users(id)
);

-- reviewer_id and reviewee_id hold users.id
CREATE TABLE rating_review (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NULL,
  reviewer_id INT NOT NULL,
  reviewee_id INT NOT NULL,
  rating DECIMAL(2,1) NOT NULL,
  comment TEXT NULL,
  UNIQUE KEY uq_rating_job_reviewer (job_id, reviewer_id),
  FOREIGN KEY (reviewer_id) REFERENCES users(id),
  FOREIGN KEY (reviewee_id) REFERENCES users(id)
);

CREATE TABLE notification (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  content TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
