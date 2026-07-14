const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Enable CORS for all requests (crucial for local file:// protocol access)
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Serve public static assets
app.use(express.static(path.join(__dirname, 'public')));
// Serve uploaded card templates
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Ensure directories exist
if (!fs.existsSync(path.join(__dirname, 'uploads'))) {
  fs.mkdirSync(path.join(__dirname, 'uploads'));
}
if (!fs.existsSync(path.join(__dirname, 'public'))) {
  fs.mkdirSync(path.join(__dirname, 'public'));
}

const DB_FILE = path.join(__dirname, 'database.json');

// Default user settings fallback
function getDefaultSettings(eventName = "مناسبتي الكبرى") {
  return {
    eventName: eventName,
    whatsappTemplate: "السلام عليكم ورحمة الله وبركاته،\nيسرنا دعوتكم لحضور {event_name}.\n\nالاسم: {name}\nرابط الدعوة الخاص وتأكيد الحضور:\n{link}\n\nنسعد بلقائكم ✨",
    cardTemplateUrl: "",
    locationUrl: "", // Google Maps Link
    rsvpDeadline: "", // RSVP Deadline DateTime
    showDeadline: true, // Show/Hide deadline alert on RSVP
    deadlineCalendarType: "gregorian", // gregorian | hijri | both
    deadlineLabel: "آخر موعد لتأكيد الحضور هو:",
    defaultAllowedScans: 1, // Default allowed scans count
    scansExceededMessage: "عذراً، تم استخدام ومسح هذا الباركود مسبقاً الحد الأقصى من المرات المسموح بها ({limit} من المرات).",
    attendingMessage: "شكرًا لتأكيد حضورك، نسعد بلقائك! ✨",
    nonAttendingMessage: "نشكر لك ردك، ونأسف لعدم تمكنك من الحضور.",
    cardConfig: {
      showName: true,
      nameX: 250,
      nameY: 350,
      nameSize: 28,
      nameColor: "#d4af37", // Gold default
      nameFont: "Tajawal",
      qrX: 225,
      qrY: 480,
      qrSize: 150,
      qrFgColor: "#000000",
      qrBgType: "white",
      qrBgColor: "#ffffff"
    }
  };
}

// Initialize database file with auto-migration support
function initDb() {
  let db = { users: [], guests: [], events: [] };
  
  if (fs.existsSync(DB_FILE)) {
    try {
      const fileData = fs.readFileSync(DB_FILE, 'utf-8');
      db = JSON.parse(fileData);
    } catch (e) {
      console.error("Migration read error:", e);
      db = { users: [], guests: [], events: [] };
    }
  }

  // Ensure top-level arrays/objects exist
  if (!db.users) db.users = [];
  if (!db.guests) db.guests = [];
  if (!db.events) db.events = [];

  // Ensure default admin user is registered
  const hasAdmin = db.users.some(u => u.username === 'admin');
  if (!hasAdmin) {
    db.users.push({
      id: "ADMIN_ROOT",
      name: "المدير العام",
      username: "admin",
      password: "Admin@Duyoufi2026",
      maxQrCodes: 999999, // Distant limit for root admin
      email: "admin@duyoufi.com",
      phone: "966500000000",
      telegram: "@moon_light_m14",
      subscriptionStart: new Date().toISOString(),
      subscriptionEnd: new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000).toISOString(), // 10 Years
      status: "active",
      role: "admin",
      lastLogin: "",
      notes: "حساب المدير الافتراضي للمنصة",
      allowDeleteGuests: true, // Default permissions
      allowEditGuests: true
    });
  }

  // Set defaults for existing users if missing
  db.users.forEach(u => {
    if (u.maxQrCodes === undefined) {
      u.maxQrCodes = u.role === 'admin' ? 999999 : 100;
    }
    if (u.allowDeleteGuests === undefined) u.allowDeleteGuests = true;
    if (u.allowEditGuests === undefined) u.allowEditGuests = true;
  });

  // Ensure every event has the new fields populated
  db.events.forEach(e => {
    if (e.locationUrl === undefined) e.locationUrl = "";
    if (e.rsvpDeadline === undefined) e.rsvpDeadline = "";
    if (e.showDeadline === undefined) e.showDeadline = true;
    if (e.deadlineCalendarType === undefined) e.deadlineCalendarType = "gregorian";
    if (e.deadlineLabel === undefined) e.deadlineLabel = "آخر موعد لتأكيد الحضور هو:";
    if (e.defaultAllowedScans === undefined) e.defaultAllowedScans = 1;
    if (e.scansExceededMessage === undefined) e.scansExceededMessage = "عذراً، تم استخدام ومسح هذا الباركود مسبقاً الحد الأقصى من المرات المسموح بها ({limit} من المرات).";
    if (e.attendingMessage === undefined) e.attendingMessage = "شكرًا لتأكيد حضورك، نسعد بلقائك! ✨";
    if (e.nonAttendingMessage === undefined) e.nonAttendingMessage = "نشكر لك ردك، ونأسف لعدم تمكنك من الحضور.";
  });

  // Ensure every guest has the new scanning limit fields
  db.guests.forEach(g => {
    if (g.allowedScans === undefined) g.allowedScans = 1;
    if (g.scanCount === undefined) g.scanCount = g.checked_in ? 1 : 0;
  });

  // Migrate old settings object (user-based) to events (multiple events per user)
  if (db.settings) {
    for (const userId of Object.keys(db.settings)) {
      const userSettings = db.settings[userId];
      const hasEvent = db.events.some(e => e.userId === userId);
      
      if (!hasEvent) {
        // Create default event
        const defaultEventId = 'event-' + Math.random().toString(36).substring(2, 8).toUpperCase();
        db.events.push({
          id: defaultEventId,
          userId: userId,
          name: userSettings.eventName || "مناسبتي الأولى",
          whatsappTemplate: userSettings.whatsappTemplate,
          cardTemplateUrl: userSettings.cardTemplateUrl,
          locationUrl: "",
          rsvpDeadline: "",
          showDeadline: true,
          deadlineCalendarType: "gregorian",
          deadlineLabel: "آخر موعد لتأكيد الحضور هو:",
          defaultAllowedScans: 1,
          attendingMessage: "شكرًا لتأكيد حضورك، نسعد بلقائك! ✨",
          nonAttendingMessage: "نشكر لك ردك، ونأسف لعدم تمكنك من الحضور.",
          cardConfig: userSettings.cardConfig
        });

        // Migrate all this user's guests to this event
        db.guests.forEach(g => {
          if (g.userId === userId) {
            g.eventId = defaultEventId;
          }
        });
      }
    }
    // Delete settings tag to clean up database
    delete db.settings;
  }

  // Ensure every guest has an eventId, if not, bind to a fallback event for the user
  db.guests.forEach(g => {
    if (!g.eventId) {
      let userEvent = db.events.find(e => e.userId === g.userId);
      if (!userEvent) {
        const newEventId = 'event-' + Math.random().toString(36).substring(2, 8).toUpperCase();
        userEvent = {
          id: newEventId,
          userId: g.userId,
          name: "مناسبتي الأولى",
          ...getDefaultSettings("مناسبتي الأولى")
        };
        db.events.push(userEvent);
      }
      g.eventId = userEvent.id;
    }
  });

  // Save the migrated database
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
}
initDb();

// Helper to read DB (with safety fallbacks)
function readDb() {
  try {
    const data = fs.readFileSync(DB_FILE, 'utf-8');
    const db = JSON.parse(data);
    
    if (!db.users) db.users = [];
    if (!db.guests) db.guests = [];
    if (!db.events) db.events = [];
    
    return db;
  } catch (err) {
    console.error("Error reading database:", err);
    return { users: [], guests: [], events: [] };
  }
}

// Helper to write DB
function writeDb(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error("Error writing database:", err);
  }
}

// Token functions (base64 session token helper)
function generateToken(user) {
  const tokenObj = {
    id: user.id,
    username: user.username,
    role: user.role,
    expiry: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  };
  return Buffer.from(JSON.stringify(tokenObj)).toString('base64');
}

function parseToken(token) {
  try {
    const jsonStr = Buffer.from(token, 'base64').toString('utf-8');
    const tokenObj = JSON.parse(jsonStr);
    if (new Date(tokenObj.expiry) < new Date()) {
      return null;
    }
    return tokenObj;
  } catch (e) {
    return null;
  }
}

// Authentication & Subscription Check Middleware
function authMiddleware(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: "الرجاء تسجيل الدخول أولاً" });
  }

  const token = authHeader.split(' ')[1];
  const tokenData = parseToken(token);

  if (!tokenData) {
    return res.status(401).json({ error: "انتهت جلسة العمل. يرجى تسجيل الدخول مجدداً" });
  }

  const db = readDb();
  const user = db.users.find(u => u.id === tokenData.id);

  if (!user) {
    return res.status(401).json({ error: "المستخدم غير موجود بالنظام" });
  }

  if (user.status === 'inactive') {
    return res.status(403).json({ error: "حسابك موقوف حالياً. يرجى التواصل مع الإدارة" });
  }

  // Check subscription expiry
  if (new Date(user.subscriptionEnd) < new Date()) {
    return res.status(403).json({ 
      error: "انتهت مدة اشتراكك، يرجى التواصل مع إدارة الموقع لتجديد الاشتراك.",
      expired: true
    });
  }

  req.user = user;
  next();
}

// Admin only middleware
function adminMiddleware(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: "غير مصرح لك بالوصول لخيارات الإدارة" });
  }
  next();
}

// Multer storage configuration for template upload
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.join(__dirname, 'uploads'));
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, 'template-' + uniqueSuffix + ext);
  }
});
const upload = multer({ storage: storage });


// ---------------- PUBLIC API ENDPOINTS ----------------

// Login Route
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: "يرجى إدخال اسم المستخدم وكلمة المرور" });
  }

  const db = readDb();
  const user = db.users.find(u => u.username.toLowerCase() === username.toLowerCase().trim());

  if (!user || user.password !== password) {
    return res.status(400).json({ error: "اسم المستخدم أو كلمة المرور غير صحيحة" });
  }

  if (user.status === 'inactive') {
    return res.status(403).json({ error: "حسابك موقوف حالياً. يرجى التواصل مع الإدارة" });
  }

  if (new Date(user.subscriptionEnd) < new Date()) {
    return res.status(403).json({ 
      error: "انتهت مدة اشتراكك، يرجى التواصل مع إدارة الموقع لتجديد الاشتراك.",
      expired: true
    });
  }

  user.lastLogin = new Date().toISOString();
  writeDb(db);

  const token = generateToken(user);
  res.json({
    message: "تم تسجيل الدخول بنجاح",
    token,
    user: {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      maxQrCodes: user.maxQrCodes,
      allowDeleteGuests: user.allowDeleteGuests !== false,
      allowEditGuests: user.allowEditGuests !== false,
      subscriptionEnd: user.subscriptionEnd
    }
  });
});

// Guest lookup (Public - RSVP page)
app.get('/api/guests/:id', (req, res) => {
  const db = readDb();
  const guest = db.guests.find(g => g.id === req.params.id);
  if (!guest) {
    return res.status(404).json({ error: "الدعوة غير موجودة" });
  }
  const event = db.events.find(e => e.id === guest.eventId);
  
  // Format response matching client expectations
  const eventSettings = event ? {
    eventName: event.name,
    whatsappTemplate: event.whatsappTemplate,
    cardTemplateUrl: event.cardTemplateUrl,
    locationUrl: event.locationUrl || "",
    rsvpDeadline: event.rsvpDeadline || "",
    showDeadline: event.showDeadline !== false,
    deadlineCalendarType: event.deadlineCalendarType || "gregorian",
    deadlineLabel: event.deadlineLabel || "آخر موعد لتأكيد الحضور هو:",
    defaultAllowedScans: event.defaultAllowedScans || 1,
    scansExceededMessage: event.scansExceededMessage || "عذراً، تم استخدام ومسح هذا الباركود مسبقاً الحد الأقصى من المرات المسموح بها ({limit} من المرات).",
    attendingMessage: event.attendingMessage || "شكرًا لتأكيد حضورك، نسعد بلقائك! ✨",
    nonAttendingMessage: event.nonAttendingMessage || "نشكر لك ردك، ونأسف لعدم تمكنك من الحضور.",
    cardConfig: event.cardConfig
  } : getDefaultSettings();

  res.json({ guest, settings: eventSettings });
});

// Guest RSVP submission (Public - RSVP buttons)
app.put('/api/guests/:id', (req, res) => {
  const { status } = req.body;
  if (!status || !['attending', 'non-attending'].includes(status)) {
    return res.status(400).json({ error: "حالة الحضور غير صالحة" });
  }

  const db = readDb();
  const guestIndex = db.guests.findIndex(g => g.id === req.params.id);

  if (guestIndex === -1) {
    return res.status(404).json({ error: "المدعو غير موجود" });
  }

  const guest = db.guests[guestIndex];
  const event = db.events.find(e => e.id === guest.eventId);
  
  // Enforce response deadline
  if (event && event.rsvpDeadline) {
    const deadline = new Date(event.rsvpDeadline);
    if (deadline < new Date()) {
      return res.status(403).json({ error: "عذراً، انتهت المهلة المحددة لتأكيد الحضور لهذه المناسبة." });
    }
  }

  guest.status = status;
  guest.updated_at = new Date().toISOString();

  db.guests[guestIndex] = guest;
  writeDb(db);
  res.json(guest);
});


// ---------------- PROTECTED API ENDPOINTS (Token Required) ----------------

// Get all events for the logged-in user
app.get('/api/events', authMiddleware, (req, res) => {
  const db = readDb();
  const userEvents = db.events.filter(e => e.userId === req.user.id);
  res.json(userEvents);
});

// Create a new event
app.post('/api/events', authMiddleware, (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "اسم المناسبة مطلوب" });
  }

  const db = readDb();
  const eventId = 'event-' + Math.random().toString(36).substring(2, 8).toUpperCase();
  
  const defaultSet = getDefaultSettings(name.trim());
  const newEvent = {
    id: eventId,
    userId: req.user.id,
    name: name.trim(),
    whatsappTemplate: defaultSet.whatsappTemplate,
    cardTemplateUrl: defaultSet.cardTemplateUrl,
    locationUrl: defaultSet.locationUrl,
    rsvpDeadline: defaultSet.rsvpDeadline,
    showDeadline: defaultSet.showDeadline,
    deadlineCalendarType: defaultSet.deadlineCalendarType,
    deadlineLabel: defaultSet.deadlineLabel,
    defaultAllowedScans: defaultSet.defaultAllowedScans,
    scansExceededMessage: defaultSet.scansExceededMessage,
    attendingMessage: defaultSet.attendingMessage,
    nonAttendingMessage: defaultSet.nonAttendingMessage,
    cardConfig: defaultSet.cardConfig
  };

  db.events.push(newEvent);
  writeDb(db);
  res.status(201).json(newEvent);
});

// Delete an event (and clean up its guests)
app.delete('/api/events/:id', authMiddleware, (req, res) => {
  const db = readDb();
  const eventIdx = db.events.findIndex(e => e.id === req.params.id && e.userId === req.user.id);

  if (eventIdx === -1) {
    return res.status(404).json({ error: "المناسبة غير موجودة" });
  }

  db.events.splice(eventIdx, 1);
  db.guests = db.guests.filter(g => g.eventId !== req.params.id);

  writeDb(db);
  res.json({ message: "تم حذف المناسبة وإلغاء كافة مدعويها بنجاح" });
});

// Get all guests for a specific event
app.get('/api/guests', authMiddleware, (req, res) => {
  const { eventId } = req.query;
  if (!eventId) {
    return res.status(400).json({ error: "معرف المناسبة (eventId) مطلوب" });
  }

  const db = readDb();
  const userGuests = db.guests.filter(g => g.userId === req.user.id && g.eventId === eventId);
  res.json(userGuests);
});

// Add a single guest (with QR Code limits verification)
app.post('/api/guests', authMiddleware, (req, res) => {
  const { name, phone, eventId, allowedScans } = req.body;
  if (!name) {
    return res.status(400).json({ error: "اسم الضيف مطلوب" });
  }
  if (!eventId) {
    return res.status(400).json({ error: "معرف المناسبة مطلوب" });
  }

  const db = readDb();

  // Verify limit across all events
  const currentTotalGuests = db.guests.filter(g => g.userId === req.user.id).length;
  if (currentTotalGuests >= req.user.maxQrCodes) {
    return res.status(400).json({ 
      error: `لقد تجاوزت الحد الأقصى المسموح به لعدد باركودات المدعوين (الحد الأقصى: ${req.user.maxQrCodes}). يرجى التواصل مع الإدارة لزيادة الحد.` 
    });
  }

  const event = db.events.find(e => e.id === eventId);
  const scansLimit = allowedScans !== undefined ? parseInt(allowedScans) : (event ? event.defaultAllowedScans || 1 : 1);
  
  let guestId;
  do {
    guestId = Math.random().toString(36).substring(2, 8).toUpperCase();
  } while (db.guests.some(g => g.id === guestId));

  const newGuest = {
    id: guestId,
    userId: req.user.id,
    eventId: eventId,
    name: name.trim(),
    phone: phone ? phone.trim() : "",
    status: "pending",
    checked_in: false,
    allowedScans: scansLimit,
    scanCount: 0,
    updated_at: new Date().toISOString()
  };

  db.guests.push(newGuest);
  writeDb(db);
  res.status(201).json(newGuest);
});

// Import bulk guests (with limits verification)
app.post('/api/guests/bulk', authMiddleware, (req, res) => {
  const { names, eventId } = req.body;
  if (!names || !Array.isArray(names)) {
    return res.status(400).json({ error: "قائمة الأسماء مطلوبة" });
  }
  if (!eventId) {
    return res.status(400).json({ error: "معرف المناسبة مطلوب" });
  }

  const db = readDb();

  // Verify limit
  const currentTotalGuests = db.guests.filter(g => g.userId === req.user.id).length;
  const remaining = req.user.maxQrCodes - currentTotalGuests;
  if (names.length > remaining) {
    return res.status(400).json({ 
      error: `العدد المطلوب إضافته (${names.length}) يتجاوز الحد المتبقي المسموح به لباركودات المدعوين (المتبقي: ${remaining > 0 ? remaining : 0} من أصل ${req.user.maxQrCodes}). يرجى التواصل مع الإدارة لتجديد أو تمديد الاشتراك.` 
    });
  }

  const event = db.events.find(e => e.id === eventId);
  const defScans = event ? (event.defaultAllowedScans || 1) : 1;

  const addedGuests = [];

  names.forEach(item => {
    let name = "";
    let phone = "";
    let itemScans = defScans;
    if (typeof item === 'string') {
      name = item.trim();
    } else if (item && typeof item === 'object') {
      name = item.name ? item.name.trim() : "";
      phone = item.phone ? item.phone.trim() : "";
      if (item.allowedScans !== undefined) {
        itemScans = parseInt(item.allowedScans);
      }
    }

    if (!name) return;

    let guestId;
    do {
      guestId = Math.random().toString(36).substring(2, 8).toUpperCase();
    } while (db.guests.some(g => g.id === guestId) || addedGuests.some(g => g.id === guestId));

    const newGuest = {
      id: guestId,
      userId: req.user.id,
      eventId: eventId,
      name,
      phone,
      status: "pending",
      checked_in: false,
      allowedScans: itemScans,
      scanCount: 0,
      updated_at: new Date().toISOString()
    };

    db.guests.push(newGuest);
    addedGuests.push(newGuest);
  });

  writeDb(db);
  res.json({ message: `تمت إضافة ${addedGuests.length} ضيف بنجاح`, guests: addedGuests });
});

// Update guest check-in (Scanner checkin logic with scan limits)
app.put('/api/guests/checkin/:id', authMiddleware, (req, res) => {
  const { checked_in } = req.body;
  const db = readDb();
  const guestIndex = db.guests.findIndex(g => g.id === req.params.id);

  if (guestIndex === -1) {
    return res.status(404).json({ error: "الضيف غير موجود" });
  }

  const guest = db.guests[guestIndex];
  
  if (guest.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: "غير مصرح لك بالتحكم بهذا الضيف" });
  }

  if (checked_in === true) {
    if (guest.scanCount >= guest.allowedScans) {
      const event = db.events.find(e => e.id === guest.eventId);
      const msgTemplate = (event && event.scansExceededMessage) 
        ? event.scansExceededMessage 
        : "عذراً، تم استخدام ومسح هذا الباركود مسبقاً الحد الأقصى من المرات المسموح بها ({limit} من المرات).";
      const finalMsg = msgTemplate.replace(/{limit}/g, guest.allowedScans);
      return res.status(400).json({ error: finalMsg });
    }
    guest.scanCount++;
    guest.checked_in = true;
  } else if (checked_in === false) {
    guest.scanCount = 0;
    guest.checked_in = false;
  }
  
  guest.updated_at = new Date().toISOString();
  db.guests[guestIndex] = guest;
  writeDb(db);
  res.json(guest);
});

// Edit Guest Details (Authenticated & Permission Restricted)
app.put('/api/guests/edit/:id', authMiddleware, (req, res) => {
  if (!req.user.allowEditGuests && req.user.role !== 'admin') {
    return res.status(403).json({ error: "غير مسموح لك بتعديل بيانات الضيوف بحسب صلاحيات حسابك" });
  }

  const { name, phone, allowedScans } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "اسم الضيف مطلوب" });
  }

  const db = readDb();
  const guestIdx = db.guests.findIndex(g => g.id === req.params.id && g.userId === req.user.id);
  if (guestIdx === -1) {
    return res.status(404).json({ error: "الضيف غير موجود في قائمتك" });
  }

  db.guests[guestIdx].name = name.trim();
  db.guests[guestIdx].phone = phone ? phone.trim() : "";
  if (allowedScans !== undefined) {
    db.guests[guestIdx].allowedScans = parseInt(allowedScans) || 1;
  }
  db.guests[guestIdx].updated_at = new Date().toISOString();

  writeDb(db);
  res.json(db.guests[guestIdx]);
});

// Delete single guest (Authenticated & Permission Restricted)
app.delete('/api/guests/:id', authMiddleware, (req, res) => {
  const db = readDb();
  const guest = db.guests.find(g => g.id === req.params.id);

  if (!guest) {
    return res.status(404).json({ error: "الضيف غير موجود" });
  }

  if (guest.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: "غير مصرح لك بحذف هذا الضيف" });
  }

  // Enforce delete guests permissions
  if (guest.userId === req.user.id && req.user.role !== 'admin' && !req.user.allowDeleteGuests) {
    return res.status(403).json({ error: "غير مسموح لك بحذف الضيوف بحسب صلاحيات حسابك" });
  }

  db.guests = db.guests.filter(g => g.id !== req.params.id);
  writeDb(db);
  res.json({ message: "تم حذف الضيف بنجاح" });
});

// Get settings for a specific event
app.get('/api/settings', authMiddleware, (req, res) => {
  const { eventId } = req.query;
  if (!eventId) {
    return res.status(400).json({ error: "معرف المناسبة مطلوب" });
  }

  const db = readDb();
  const event = db.events.find(e => e.id === eventId && e.userId === req.user.id);
  if (!event) {
    return res.status(404).json({ error: "المناسبة غير موجودة" });
  }

  res.json({
    eventName: event.name,
    whatsappTemplate: event.whatsappTemplate,
    cardTemplateUrl: event.cardTemplateUrl,
    locationUrl: event.locationUrl || "",
    rsvpDeadline: event.rsvpDeadline || "",
    showDeadline: event.showDeadline !== false,
    deadlineCalendarType: event.deadlineCalendarType || "gregorian",
    deadlineLabel: event.deadlineLabel || "آخر موعد لتأكيد الحضور هو:",
    defaultAllowedScans: event.defaultAllowedScans || 1,
    scansExceededMessage: event.scansExceededMessage || "عذراً، تم استخدام ومسح هذا الباركود مسبقاً الحد الأقصى من المرات المسموح بها ({limit} من المرات).",
    attendingMessage: event.attendingMessage || "شكرًا لتأكيد حضورك، نسعد بلقائك! ✨",
    nonAttendingMessage: event.nonAttendingMessage || "نشكر لك ردك، ونأسف لعدم تمكنك من الحضور.",
    cardConfig: event.cardConfig
  });
});

app.post('/api/settings', authMiddleware, (req, res) => {
  const { eventId, eventName, whatsappTemplate, locationUrl, rsvpDeadline, showDeadline, deadlineCalendarType, deadlineLabel, defaultAllowedScans, scansExceededMessage, attendingMessage, nonAttendingMessage, cardConfig } = req.body;
  if (!eventId) {
    return res.status(400).json({ error: "معرف المناسبة مطلوب" });
  }

  const db = readDb();
  const eventIdx = db.events.findIndex(e => e.id === eventId && e.userId === req.user.id);
  if (eventIdx === -1) {
    return res.status(404).json({ error: "المناسبة غير موجودة" });
  }

  if (eventName) db.events[eventIdx].name = eventName.trim();
  if (whatsappTemplate !== undefined) db.events[eventIdx].whatsappTemplate = whatsappTemplate;
  if (locationUrl !== undefined) db.events[eventIdx].locationUrl = locationUrl.trim();
  if (rsvpDeadline !== undefined) db.events[eventIdx].rsvpDeadline = rsvpDeadline;
  if (showDeadline !== undefined) db.events[eventIdx].showDeadline = !!showDeadline;
  if (deadlineCalendarType !== undefined) db.events[eventIdx].deadlineCalendarType = deadlineCalendarType;
  if (deadlineLabel !== undefined) db.events[eventIdx].deadlineLabel = deadlineLabel.trim();
  if (defaultAllowedScans !== undefined) db.events[eventIdx].defaultAllowedScans = parseInt(defaultAllowedScans) || 1;
  if (scansExceededMessage !== undefined) db.events[eventIdx].scansExceededMessage = scansExceededMessage.trim();
  if (attendingMessage !== undefined) db.events[eventIdx].attendingMessage = attendingMessage.trim();
  if (nonAttendingMessage !== undefined) db.events[eventIdx].nonAttendingMessage = nonAttendingMessage.trim();
  if (cardConfig) db.events[eventIdx].cardConfig = cardConfig;

  writeDb(db);
  res.json(db.events[eventIdx]);
});

// Apply defaultAllowedScans to all current guests in bulk
app.post('/api/settings/apply-scans-bulk', authMiddleware, (req, res) => {
  const { eventId, allowedScans } = req.body;
  if (!eventId) {
    return res.status(400).json({ error: "معرف المناسبة مطلوب" });
  }
  const limit = parseInt(allowedScans);
  if (isNaN(limit) || limit < 1) {
    return res.status(400).json({ error: "العدد المدخل غير صالح" });
  }
  
  const db = readDb();
  const event = db.events.find(e => e.id === eventId && e.userId === req.user.id);
  if (!event) {
    return res.status(404).json({ error: "المناسبة غير موجودة" });
  }

  let updatedCount = 0;
  db.guests.forEach(g => {
    if (g.eventId === eventId) {
      g.allowedScans = limit;
      updatedCount++;
    }
  });

  writeDb(db);
  res.json({ message: `تم تحديث سعة مسح الباركود لـ ${updatedCount} ضيف بنجاح.` });
});

// Upload template card for a specific event
app.post('/api/upload-template', authMiddleware, upload.single('template'), (req, res) => {
  const { eventId } = req.body;
  if (!eventId) {
    return res.status(400).json({ error: "معرف المناسبة مطلوب" });
  }
  if (!req.file) {
    return res.status(400).json({ error: "الرجاء اختيار ملف صورة" });
  }
  
  const db = readDb();
  const eventIdx = db.events.findIndex(e => e.id === eventId && e.userId === req.user.id);
  if (eventIdx === -1) {
    return res.status(404).json({ error: "المناسبة غير موجودة" });
  }
  
  const relativePath = '/uploads/' + req.file.filename;
  db.events[eventIdx].cardTemplateUrl = relativePath;
  writeDb(db);

  res.json({
    message: "تم رفع قالب البطاقة بنجاح",
    url: relativePath
  });
});

// Get user's current guest count & max allowed (to display remaining capacity)
app.get('/api/users/usage', authMiddleware, (req, res) => {
  const db = readDb();
  const currentTotal = db.guests.filter(g => g.userId === req.user.id).length;
  res.json({
    used: currentTotal,
    max: req.user.maxQrCodes,
    subscriptionEnd: req.user.subscriptionEnd
  });
});


// ---------------- ADMIN ONLY ENDPOINTS (Admin Authorization Required) ----------------

// Get stats for Admin panel
app.get('/api/admin/stats', authMiddleware, adminMiddleware, (req, res) => {
  const db = readDb();
  const totalUsers = db.users.length;
  const activeUsers = db.users.filter(u => u.status === 'active').length;
  
  const now = new Date();
  const expiredUsers = db.users.filter(u => new Date(u.subscriptionEnd) < now).length;
  
  const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const expiringSoonUsers = db.users.filter(u => {
    const end = new Date(u.subscriptionEnd);
    return end >= now && end <= sevenDaysFromNow;
  }).length;

  res.json({
    totalUsers,
    activeUsers,
    expiredUsers,
    expiringSoonUsers
  });
});

// Get list of all users
app.get('/api/admin/users', authMiddleware, adminMiddleware, (req, res) => {
  const db = readDb();
  const usersWithCounts = db.users.map(u => {
    const count = db.guests.filter(g => g.userId === u.id).length;
    return { ...u, guestsCount: count };
  });
  res.json(usersWithCounts);
});

// Create a new user
app.post('/api/admin/users', authMiddleware, adminMiddleware, (req, res) => {
  const { name, username, password, maxQrCodes, allowDeleteGuests, allowEditGuests, email, phone, telegram, subscriptionStart, subscriptionEnd, status, notes } = req.body;
  
  if (!name || !username || !password || !subscriptionEnd) {
    return res.status(400).json({ error: "يرجى تعبئة الحقول الأساسية: الاسم، اسم المستخدم، كلمة المرور، ونهاية الاشتراك" });
  }

  const db = readDb();
  
  if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase().trim())) {
    return res.status(400).json({ error: "اسم المستخدم مسجل مسبقاً، يرجى اختيار اسم مستخدم آخر" });
  }

  const newUserId = 'user-' + Math.random().toString(36).substring(2, 9).toUpperCase();
  const newUser = {
    id: newUserId,
    name: name.trim(),
    username: username.trim(),
    password: password,
    maxQrCodes: maxQrCodes ? parseInt(maxQrCodes) : 100,
    allowDeleteGuests: allowDeleteGuests !== false,
    allowEditGuests: allowEditGuests !== false,
    email: email ? email.trim() : "",
    phone: phone ? phone.trim() : "",
    telegram: telegram ? telegram.trim() : "",
    subscriptionStart: subscriptionStart || new Date().toISOString(),
    subscriptionEnd: new Date(subscriptionEnd).toISOString(),
    status: status || "active",
    role: "user",
    lastLogin: "",
    notes: notes ? notes.trim() : ""
  };

  db.users.push(newUser);
  
  // Initialize user's first event automatically
  const eventId = 'event-' + Math.random().toString(36).substring(2, 8).toUpperCase();
  db.events.push({
    id: eventId,
    userId: newUserId,
    name: "مناسبتي الأولى",
    ...getDefaultSettings("مناسبتي الأولى")
  });
  
  writeDb(db);
  res.status(201).json(newUser);
});

// Modify/Update an existing user
app.put('/api/admin/users/:id', authMiddleware, adminMiddleware, (req, res) => {
  const { name, username, password, maxQrCodes, allowDeleteGuests, allowEditGuests, email, phone, telegram, subscriptionStart, subscriptionEnd, status, notes } = req.body;
  const db = readDb();
  
  const userIdx = db.users.findIndex(u => u.id === req.params.id);
  if (userIdx === -1) {
    return res.status(404).json({ error: "المستخدم غير موجود بالنظام" });
  }

  const user = db.users[userIdx];

  if (user.id === 'ADMIN_ROOT') {
    if (username && username !== 'admin') {
      return res.status(400).json({ error: "لا يمكن تعديل اسم مستخدم المدير العام الرئيسي" });
    }
    if (status && status !== 'active') {
      return res.status(400).json({ error: "لا يمكن إيقاف حساب المدير العام الرئيسي" });
    }
  } else {
    if (username && username !== user.username) {
      if (db.users.some(u => u.id !== user.id && u.username.toLowerCase() === username.toLowerCase().trim())) {
        return res.status(400).json({ error: "اسم المستخدم الجديد مسجل مسبقاً لمستخدم آخر" });
      }
      user.username = username.trim();
    }
    if (status) user.status = status;
  }

  if (name) user.name = name.trim();
  if (password) user.password = password;
  if (maxQrCodes !== undefined) user.maxQrCodes = parseInt(maxQrCodes);
  if (allowDeleteGuests !== undefined) user.allowDeleteGuests = !!allowDeleteGuests;
  if (allowEditGuests !== undefined) user.allowEditGuests = !!allowEditGuests;
  if (email !== undefined) user.email = email.trim();
  if (phone !== undefined) user.phone = phone.trim();
  if (telegram !== undefined) user.telegram = telegram.trim();
  if (subscriptionStart) user.subscriptionStart = new Date(subscriptionStart).toISOString();
  if (subscriptionEnd) user.subscriptionEnd = new Date(subscriptionEnd).toISOString();
  if (notes !== undefined) user.notes = notes.trim();

  db.users[userIdx] = user;
  writeDb(db);
  res.json(user);
});

// Delete user (and clean up their events, guests)
app.delete('/api/admin/users/:id', authMiddleware, adminMiddleware, (req, res) => {
  if (req.params.id === 'ADMIN_ROOT') {
    return res.status(400).json({ error: "لا يمكن حذف حساب المدير العام الرئيسي" });
  }

  const db = readDb();
  const userExists = db.users.some(u => u.id === req.params.id);

  if (!userExists) {
    return res.status(404).json({ error: "المستخدم غير موجود" });
  }

  db.users = db.users.filter(u => u.id !== req.params.id);
  db.guests = db.guests.filter(g => g.userId !== req.params.id);
  db.events = db.events.filter(e => e.userId !== req.params.id);

  writeDb(db);
  res.json({ message: "تم حذف المستخدم وإزالة كافة فعالياته ومدعويه بالكامل" });
});

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
