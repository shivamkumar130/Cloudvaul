const express = require('express');
const mysql = require('mysql2');
const path = require('path');
const bcrypt = require('bcryptjs');
const multer = require('multer'); 
const fs = require('fs'); 
const session = require('express-session');
const archiver = require('archiver'); // Add this line
const cron = require('node-cron');

const app = express();
const uploadsDir = path.join(__dirname, 'uploads');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
  secret: 'your-secret-key',
  resave: false,
  saveUninitialized: true,
  cookie: { secure: false }  
}));

app.use(express.static(path.join(__dirname, 'public')));
//app.use('/upload', express.static(path.join(__dirname, 'uploads')));


const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    console.log("Saving file to uploads directory...");
    cb(null, 'uploads');
  },
  filename: (req, file, cb) => {
    console.log("File being saved as:", file.originalname);
    cb(null, file.originalname);
  },
});


const upload = multer({ storage });

const db = mysql.createConnection({
  host: 'localhost',
  user: 'root',
  password: 'mysql123',
  database: 'test1',
});

db.connect((err) => {
  if (err) {
    console.error('Database connection failed:', err);
  } else {
    console.log('Connected to MySQL');
  }
});

function isAuthenticated(req, res, next) {
  if (req.session && req.session.userId) {
    return next(); 
  }
  res.redirect('/login');
}

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/login.html'));
});

app.get('/signup', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/signup.html'));
});

app.post('/signup', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).send('All fields are required.');

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const query = 'INSERT INTO users (name, email, password) VALUES (?, ?, ?)';
    db.query(query, [name, email, hashedPassword], err => {
      if (err) return res.status(500).send('Error signing up');
      console.log('User registered successfully');
      req.session.userId = db.threadId;
      req.session.name = name;
      req.session.email = email;
      res.send('Signup successful!');
    });
  } catch (error) {
    res.status(500).send('Server error');
  }
});



app.post('/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Email and password are required.' });
  }

  const query = 'SELECT * FROM users WHERE email = ?';
  
  db.query(query, [email], async (err, results) => {
    if (err) {
      console.error('Database query error:', err);
      return res.status(500).json({ success: false, message: 'Database error' });
    }

    if (results.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    const user = results[0];

    try {
      const passwordMatch = await bcrypt.compare(password, user.password);
      if (!passwordMatch) {
        return res.status(401).json({ success: false, message: 'Invalid email or password' });
      }

      req.session.userId = user.id;  
      console.log("User ID set in session:", req.session.userId);

      req.session.name = user.name;  
      req.session.email = user.email;

      console.log(req.session.userId);
      console.log(req.session.name);
      console.log(req.session.email);
      
      const loginQuery = 'INSERT INTO login_logs (user_id, login_time) VALUES (?, NOW())';
      db.query(loginQuery, [user.id], (err, loginResult) => {

        if (err) {
          console.error('Error inserting login log:', err);
          return res.status(500).json({ success: false, message: 'Database error while logging login' });
        }
        
        console.log("Login log inserted successfully.");
        res.json({
          success: true,
          message: "Login successful",
          redirect: "/tab.html"
        });
      });

    } catch (error) {
      console.error('Error during login:', error);
      return res.status(500).json({ success: false, message: 'Server error' });
    }
  });
});

app.get('/logout', (req, res) => {
  if (!req.session.userId) {
    console.log('No userId in session, cannot logout');
    return res.status(401).json({ success: false, message: 'Not logged in' });
  }

  const logoutQuery = 'UPDATE login_logs SET logout_time = NOW() WHERE user_id = ? ORDER BY id DESC LIMIT 1';

  db.query(logoutQuery, [req.session.userId], (err, result) => {
    if (err) {
      console.error('Error updating login_logs:', err);
      return res.status(500).json({ success: false, message: 'Database error' });
    }
    console.log('Login logs updated:', result.affectedRows);

    const query = `
      SELECT f.id, f.filename, f.password, f.created_at, u.name AS user_name, u.email AS user_email
      FROM files f 
      JOIN users u ON f.user_id = u.id 
      WHERE f.user_id = ?
    `;

    db.query(query, [req.session.userId], (err, results) => {
      if (err) {
        console.error('Error in JOIN query:', err);
        return res.status(500).json({ success: false, message: 'Database query error' });
      }

      console.log('Joined files and user data on logout:', results);

      req.session.destroy((err) => {
        if (err) {
          console.error('Error destroying session:', err);
          return res.status(500).json({ success: false, message: 'Logout failed' });
        }

        res.json({
          success: true,
          message: 'Logout successful',
          userFiles: results,
          redirect: '/login.html'
        });
      });
    });
  });
});

app.post('/upload', isAuthenticated, upload.single('file'), async (req, res) => {
  console.log("Upload route hit.");

  if (!req.file) {
    console.error("No file received.");
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const { userId } = req.session;
  const { password } = req.body;
  const filename = req.file.originalname;

  let hashedPassword = null;
  if (password) {
    hashedPassword = await bcrypt.hash(password, 10);
  }

  const checkQuery = 'SELECT * FROM files WHERE user_id = ? AND filename = ?';
  db.query(checkQuery, [userId, filename], (err, results) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }

    if (results.length > 0) {
      console.log("File already exists.");
      return res.json({
        exists: true,
        message: 'Same file exists. Do you want to replace it?'
      });
    } else {
      const insertFileQuery = 'INSERT INTO files (user_id, filename, password, starred) VALUES (?, ?, ?, 0)';
      db.query(insertFileQuery, [userId, filename, hashedPassword], (err) => {
        if (err) {
          console.error('Error uploading file:', err);
          return res.status(500).json({ error: 'Database error' });
        }

        console.log("File uploaded successfully.");
        const listQuery = 'SELECT filename, starred FROM files WHERE user_id = ?';
        db.query(listQuery, [userId], (err, results) => {
          if (err) {
            return res.status(500).json({ error: 'Database error' });
          }
          const files = results.map(row => ({
            filename: row.filename,
            starred: row.starred
          }));
          res.json({ message: 'File uploaded successfully', filename, files });
        });
      });
    }
  });
});
  
  app.post('/confirm-replace', isAuthenticated, upload.single('file'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
    }

    const { userId } = req.session;
    const { password } = req.body;
    const filename = req.file.originalname;
    const filePath = path.join(__dirname, 'uploads', filename); 
    
    console.log("Temporary uploaded file path:", req.file.path);
    const deleteQuery = 'DELETE FROM files WHERE user_id = ? AND filename = ?';
    
    db.query(deleteQuery, [userId, filename], async (err, result) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }

        let hashedPassword = null;
        if (password) {
            hashedPassword = await bcrypt.hash(password, 10);
        }
        
       
        fs.rename(req.file.path, filePath, (err) => {
          

            if (err) {
                console.error('Error saving file:', err);
                return res.status(500).json({ error: 'File system error' });
            }
            console.log("File replaced successfully!");
            
            const insertFileQuery = 'INSERT INTO files (user_id, filename, password, starred) VALUES (?, ?, ?, 0)';

            db.query(insertFileQuery, [userId, filename, hashedPassword], (err, result) => {
                if (err) {
                    console.error('Error uploading file:', err);
                    return res.status(500).json({ error: 'Database error' });
                }

                console.log("Received password:", req.body.password);

                
                const listQuery = 'SELECT filename, starred FROM files WHERE user_id = ?';
                db.query(listQuery, [userId], (err, results) => {
                  if (err) {
                    return res.status(500).json({ error: 'Database error' });
                  }
                  const files = results.map(row => ({
                    filename: row.filename,
                    starred: row.starred
                }));
                
                            
                    res.json({ message: 'File replaced successfully', files: files });
                    console.log("File metadata and content stored successfully.");
                });
            });
        });
    });
});



app.get('/tab.html', isAuthenticated, (req, res) => {
  const { userId } = req.session;
  const query = 'SELECT f.filename, f.created_at, f.compression_ratio, u.name AS user_name, u.email AS user_email FROM files f JOIN users u ON f.user_id = u.id WHERE f.user_id = ?';
  
  db.query(query, [userId], (err, results) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }
    const files = results.map(row => ({
      filename: row.filename,
      created_at: row.created_at,
      compression_ratio: row.compression_ratio,
      user_name: row.user_name,
      user_email: row.user_email
    }));
    res.json({ files });
  });
});

app.post('/uploadText', isAuthenticated, upload.single('file'), (req, res) => { 
  console.log("Upload route hit.");

  if (!req.file) {
    console.error("No file received.");
    return res.status(400).json({ error: 'No file uploaded' });
  }
  -
  console.log("File uploaded:", req.file.originalname);
  const filename = req.file.originalname;
  const { userId,email, name } = req.session;
  console.log(userId);
  console.log(email);
  console.log(name);

  const insertFileQuery = 'INSERT INTO editfiles (user_id, filename, content) VALUES (?, ?, ?)'; 
  const fileContent = fs.readFileSync(req.file.path, 'utf8');

  db.query(insertFileQuery, [userId, filename, fileContent], (err, result) => {
    if (err) {
      console.error('Error uploading file:', err);
      return res.status(500).json({ error: 'Database error' });
    }
    console.log("File metadata and content stored successfully.");
    res.json({ message: 'File uploaded and metadata stored' });
  });
});

// Modified file list route to include compression status
app.get('/folder', isAuthenticated, (req, res) => {
  const { userId } = req.session;
  const query = 'SELECT filename, compression_ratio FROM files WHERE user_id = ?';

  db.query(query, [userId], async (err, results) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }

    const files = await Promise.all(results.map(async (row) => {
      const filePath = path.join(uploadsDir, row.filename);
      const canCompress = !row.compression_ratio && 
                         ['.png', '.jpg', '.jpeg', '.gif', '.bmp'].includes(path.extname(row.filename).toLowerCase()) &&
                         fs.existsSync(filePath);

      console.log('Checking file existence:', filePath, fs.existsSync(filePath));

      return {
        filename: row.filename,
        can_compress: canCompress
      };
    }));

    res.json(files);
  });
});

  app.get('/file/:filename', (req, res) => {
    console.log("Enter password");
    const { userId } = req.session;
    const { password } = req.query; 
    const filename = req.params.filename;
    
    const filePath = path.join(__dirname, 'uploads', filename);
    
    db.query('SELECT password FROM files WHERE filename = ? AND user_id = ?', [filename, userId], async (err, results) => {
      if (err || results.length === 0) {
        return res.status(404).json({ error: 'File not found' });
      }
      
      const storedPassword = results[0].password;
      if (storedPassword) {
        if (!password) {
          return res.status(403).json({ error: 'Password required for this file' });
        }
        const passwordMatch = await bcrypt.compare(password, storedPassword);
        if (!passwordMatch) {
          return res.status(403).json({ error: 'Invalid password' });
        }
      }
  
      
  
      if (fs.existsSync(filePath)) {
        //const fileContent = fs.readFileSync(filePath, 'utf8');
        return res.sendFile(filePath);

      } else {
        return res.status(404).json({ message: 'File not found!' });
      }
    });
  });
 
  app.get('/fileText/:filename', (req, res) => {
    const { userId } = req.session;
    const filename = req.params.filename;
    const filePath = path.join(__dirname, "uploads", req.params.filename);
    console.log(filePath);
    
    db.query('SELECT content FROM editfiles WHERE filename = ? AND user_id = ?', [filename, userId], (err, results) => {
      if (err || results.length === 0) {
        return res.status(404).json({ message: 'File not found or you do not have access' });
      }
      if (fs.existsSync(filePath)) {
        const fileContent = fs.readFileSync(filePath, 'utf8');
        //console.log(fileContent);
        
        return res.json({ content: fileContent });
      } else {
        return res.status(404).json({message: "File not found!"});
      }
    });
  }); 
  // Text Editor - update
app.post('/update/:filename', isAuthenticated, (req, res) => {
  console.log("file updating started");
  
  const filename = req.params.filename;
  const content = req.body.content;
  const { email, name, userId } = req.session; 

  console.log(req.session); 
  console.log(userId);

  if (!email || !name || !userId) {
    return res.status(401).json({ error: 'User session expired or invalid' });
  }

  if (!content) {
    return res.status(400).json({ error: 'File content cannot be empty' });
  }

  const updateFileQuery = 'UPDATE editfiles SET content = ? WHERE filename = ? AND user_id = ?';
  db.query(updateFileQuery, [content, filename, userId], (err, result) => {
    if (err) {
      console.error('Error updating file:', err);
      return res.status(500).json({ error: 'Database error' });
    }
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'File not found' });
    }
    console.log("file updated successfully");
    
    res.json({ message: 'File updated successfully' });
  });
});




app.delete('/file/:filename', isAuthenticated, (req, res) => {
  const { userId } = req.session;
  const filename = req.params.filename;
  db.query('DELETE FROM files WHERE filename = ? AND user_id = ?', [filename, userId], (err, result) => {
    if (err) {
      console.error('Error deleting file:', err);
      return res.status(500).json({ error: 'Database error' });
    }
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'File not found' });
    }
    const filePath = path.join(__dirname, 'uploads', filename);
    fs.unlink(filePath, (err) => {
      if (err) {
        console.error('Error deleting file from filesystem:', err);
        return res.status(500).json({ error: 'Error deleting file from filesystem' });
      }
      res.json({ message: 'File deleted successfully' });
    });
  });
});

app.post('/file/:filename/star', isAuthenticated, (req, res) => {
  const { userId } = req.session;
  const filename = req.params.filename;
  const { starred } = req.body; 

  const starValue = starred ? 1 : 0; 
  const query = 'UPDATE files SET starred = ? WHERE user_id = ? AND filename = ?';

  db.query(query, [starValue, userId, filename], (err, result) => {
    if (err) {
      console.error('Error updating star status:', err);
      return res.status(500).json({ error: 'Database error' });
    }
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'File not found' });
    }

    // Respond with success and the updated star status
    res.json({ 
      success: true, 
      message: starred ? 'File starred' : 'File unstarred', 
      starred: starValue 
    });
  });
});

app.get('/files/starred', isAuthenticated, (req, res) => {
  const { userId } = req.session;
  const query = 'SELECT filename FROM files WHERE user_id = ? AND starred = 1';
  
  db.query(query, [userId], (err, results) => {
    if (err) {
      console.error('Error fetching starred files:', err);
      return res.status(500).json({ error: 'Database error' });
    }

    const files = results.map(row => row.filename);
    res.json({ starredFiles: files });
  });
});

function isFileCompressed(filePath) {
  const fileExt = path.extname(filePath).toLowerCase();
  return fileExt === '.zip';
}

app.post('/compress/:filename', isAuthenticated, async (req, res) => {
  const { userId } = req.session;
  console.log("Compress route hit.");
  
  const originalFilename = req.params.filename;
  const filePath = path.join(uploadsDir, originalFilename);
  const fileExt = path.extname(originalFilename).toLowerCase();
  const isImage = ['.png', '.jpg', '.jpeg', '.gif', '.bmp'].includes(fileExt);
  const isPDF = fileExt === '.pdf';

  console.log('Checking file existence:', filePath, fs.existsSync(filePath));
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }

  if (!isImage && !isPDF) {
    return res.status(400).json({ error: 'Only image and PDF files can be compressed' });
  }

  const zipFilename = `${path.basename(originalFilename, fileExt)}-compressed-${Date.now()}.zip`;
  const zipPath = path.join(uploadsDir, zipFilename);

  if (isImage) {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', async () => {
      try {
        const originalSize = (await fs.promises.stat(filePath)).size;
        const compressedSize = (await fs.promises.stat(zipPath)).size;
        const ratio = ((compressedSize / originalSize) * 100).toFixed(2);

        db.query(`UPDATE files SET 
          filename = ?,
          compression_ratio = ?
          WHERE user_id = ? AND filename = ?`, 
          [zipFilename, ratio, userId, originalFilename], 
          (err) => {
            if (err) {
              fs.unlinkSync(zipPath);
              return res.status(500).json({ error: 'Database error' });
            }

            fs.unlinkSync(filePath);
            res.json({ 
              success: true, 
              message: 'File compressed successfully',
              filename: zipFilename,
              compressionRatio: `${ratio}%`
            });
          });
      } catch (err) {
        fs.unlinkSync(zipPath);
        res.status(500).json({ error: 'Error calculating compression ratio' });
      }
    });

    archive.on('error', (err) => {
      console.error('Compression error:', err);
      fs.unlinkSync(zipPath);
      res.status(500).json({ error: 'Compression failed' });
    });

    archive.pipe(output);
    archive.file(filePath, { name: originalFilename });
    archive.finalize();
  } else if (isPDF) {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', async () => {
      try {
        const originalSize = (await fs.promises.stat(filePath)).size;
        const compressedSize = (await fs.promises.stat(zipPath)).size;
        const ratio = ((compressedSize / originalSize) * 100).toFixed(2);

        db.query(`UPDATE files SET 
          filename = ?,
          compression_ratio = ?
          WHERE user_id = ? AND filename = ?`, 
          [zipFilename, ratio, userId, originalFilename], 
          (err) => {
            if (err) {
              fs.unlinkSync(zipPath);
              return res.status(500).json({ error: 'Database error' });
            }
            
            fs.unlinkSync(filePath);
            res.json({ 
              success: true, 
              message: 'PDF compressed successfully',
              filename: zipFilename,
              compressionRatio: `${ratio}%`
            });
          });
      } catch (err) {
        fs.unlinkSync(zipPath);
        res.status(500).json({ error: 'Error calculating compression ratio' });
      }
    });

    archive.on('error', (err) => {
      console.error('Compression error:', err);
      fs.unlinkSync(zipPath);
      res.status(500).json({ error: 'Compression failed' });
    });

    archive.pipe(output);
    archive.file(filePath, { name: originalFilename });
    archive.finalize();
  }
});

app.post('/upload/:folderId', isAuthenticated, upload.single('file'), async (req, res) => {
  const { userId } = req.session;
  const { folderId } = req.params; 
  const { password } = req.body;
  const filename = req.file.originalname;

  let hashedPassword = null;
  if (password) {
    hashedPassword = await bcrypt.hash(password, 10);
  }

  const insertFileQuery = 'INSERT INTO files (user_id, folder_id, filename, password, starred) VALUES (?, ?, ?, ?, 0)';
  db.query(insertFileQuery, [userId, folderId, filename, hashedPassword], (err) => {
    if (err) {
      console.error('Error uploading file:', err);
      return res.status(500).json({ error: 'Database error' });
    }
    res.json({ message: 'File uploaded successfully' });
  });
});

app.post('/file/:filename/trash', isAuthenticated, (req, res) => {
  const { userId } = req.session;
  const filename = req.params.filename;

  const filePath = path.join(__dirname, 'uploads', filename);

  // Check if the file exists
  if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found' });
  }

  // Move file to trash
  const deleteQuery = 'DELETE FROM files WHERE user_id = ? AND filename = ?';
  const insertTrashQuery = 'INSERT INTO trash (user_id, filename, deleted_at) VALUES (?, ?, NOW())';

  db.query(deleteQuery, [userId, filename], (err, result) => {
      if (err) {
          console.error('Error deleting file from files table:', err);
          return res.status(500).json({ error: 'Database error' });
      }

      if (result.affectedRows === 0) {
          return res.status(404).json({ error: 'File not found' });
      }

      db.query(insertTrashQuery, [userId, filename], (err) => {
          if (err) {
              console.error('Error inserting file into trash table:', err);
              return res.status(500).json({ error: 'Database error' });
          }

          res.json({ message: 'File moved to trash successfully' });
      });
  });
});

app.get('/files/trash', isAuthenticated, (req, res) => {
  const { userId } = req.session;

  const query = 'SELECT filename, deleted_at FROM trash WHERE user_id = ?';
  db.query(query, [userId], (err, results) => {
      if (err) {
          console.error('Error fetching trash files:', err);
          return res.status(500).json({ error: 'Database error' });
      }

      const trashFiles = results.map(row => ({
          filename: row.filename,
          deleted_at: row.deleted_at
      }));

      res.json({ trashFiles });
  });
});

app.post('/file/:filename/restore', isAuthenticated, (req, res) => {
  const { userId } = req.session;
  const filename = req.params.filename;

  const deleteTrashQuery = 'DELETE FROM trash WHERE user_id = ? AND filename = ?';
  const insertFileQuery = 'INSERT INTO files (user_id, filename, starred) VALUES (?, ?, 0)';

  db.query(deleteTrashQuery, [userId, filename], (err, result) => {
      if (err) {
          console.error('Error deleting file from trash table:', err);
          return res.status(500).json({ error: 'Database error' });
      }

      if (result.affectedRows === 0) {
          return res.status(404).json({ error: 'File not found in trash' });
      }

      db.query(insertFileQuery, [userId, filename], (err) => {
          if (err) {
              console.error('Error restoring file to files table:', err);
              return res.status(500).json({ error: 'Database error' });
          }

          res.json({ message: 'File restored successfully' });
      });
  });
});

cron.schedule('0 * * * *', () => {
  console.log('Running scheduled task to delete old trash files...');

  const query = `
      SELECT filename FROM trash WHERE deleted_at < NOW() - INTERVAL 24 HOUR
  `;

  db.query(query, (err, results) => {
      if (err) {
          console.error('Error fetching old trash files:', err);
          return;
      }

      results.forEach(file => {
          const filePath = path.join(__dirname, 'uploads', file.filename);

          fs.unlink(filePath, (err) => {
              if (err) {
                  console.error('Error deleting file from filesystem:', err);
              } else {
                  console.log(`Deleted file: ${file.filename}`);
              }
          });
      });

      const deleteQuery = `
          DELETE FROM trash WHERE deleted_at < NOW() - INTERVAL 24 HOUR
      `;
      db.query(deleteQuery, (err) => {
          if (err) {
              console.error('Error deleting old trash records:', err);
          } else {
              console.log('Old trash records deleted successfully');
          }
      });
  });
});
// Start server

app.listen(3000, () => {
  console.log('Server running at http://localhost:3000/login');
});

//////////////////////////////////////////////////////////////////////