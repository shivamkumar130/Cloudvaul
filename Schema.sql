-- Users Table
CREATE TABLE IF NOT EXISTS users (
  id int NOT NULL AUTO_INCREMENT,
  name varchar(255) NOT NULL,
  email varchar(255) NOT NULL,
  password varchar(255) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY email (email)
);

-- Login Logs Table
CREATE TABLE IF NOT EXISTS login_logs (
  id int NOT NULL AUTO_INCREMENT,
  user_id int NOT NULL,
  login_time timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  logout_time timestamp NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY user_id (user_id),
  CONSTRAINT login_logs_ibfk_1 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

-- Folders Table (NEW)
CREATE TABLE IF NOT EXISTS folders (
  id int NOT NULL AUTO_INCREMENT,
  user_id int NOT NULL,
  name varchar(255) NOT NULL,
  parent_folder_id int DEFAULT NULL,
  created_at timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY user_id (user_id),
  KEY parent_folder_id (parent_folder_id),
  CONSTRAINT folders_ibfk_1 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT folders_ibfk_2 FOREIGN KEY (parent_folder_id) REFERENCES folders (id) ON DELETE CASCADE
);

-- Files Table (Updated)
CREATE TABLE `files` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `folder_id` int DEFAULT NULL,
  `filename` varchar(255) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `password` varchar(255) DEFAULT NULL,
  `starred` tinyint(1) DEFAULT '0',
  `compression_ratio` float DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `user_id` (`user_id`),
  KEY `folder_id` (`folder_id`),
  CONSTRAINT `files_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `files_ibfk_2` FOREIGN KEY (`folder_id`) REFERENCES `folders` (`id`) ON DELETE CASCADE
);

-- Edit Files Table
CREATE TABLE IF NOT EXISTS editfiles (
  id int NOT NULL AUTO_INCREMENT,
  user_id int NOT NULL,
  filename varchar(255) NOT NULL,
  content text,
  created_at timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY user_id (user_id),
  CONSTRAINT editfiles_ibfk_1 FOREIGN KEY (user_id) REFERENCES users (id)
);

-- Trigger to Prevent Duplicate Files (Updated)
DELIMITER $$
CREATE TRIGGER before_file_insert 
BEFORE INSERT ON files 
FOR EACH ROW 
BEGIN
  DECLARE existing_file_count INT;

  SELECT COUNT(*) INTO existing_file_count
  FROM files
  WHERE user_id = NEW.user_id AND filename = NEW.filename AND folder_id = NEW.folder_id;

  IF existing_file_count > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Duplicate file in the same folder is not allowed';
  END IF;
END$$
DELIMITER ;

 CREATE TABLE trash (
   id int NOT NULL AUTO_INCREMENT,
   user_id int NOT NULL,
   filename varchar(255) NOT NULL,
   deleted_at datetime NOT NULL,
   PRIMARY KEY (id),
   KEY user_id (user_id),
   CONSTRAINT trash_ibfk_1 FOREIGN KEY (user_id) REFERENCES users (id)
 );
