const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');

// Memory for user states with persistence
const userStateFile = './userState.json';
const orderStatusFile = './orderStatus.json';
let userState = {};
let orderStatus = {};

// Load user state from file if exists
if (fs.existsSync(userStateFile)) {
  try {
    userState = JSON.parse(fs.readFileSync(userStateFile, 'utf8'));
  } catch (e) {
    console.error('Error loading user state:', e);
  }
}

// Load order status from file if exists
if (fs.existsSync(orderStatusFile)) {
  try {
    orderStatus = JSON.parse(fs.readFileSync(orderStatusFile, 'utf8'));
  } catch (e) {
    console.error('Error loading order status:', e);
  }
}

// Function to save user state
function saveUserState() {
  try {
    fs.writeFileSync(userStateFile, JSON.stringify(userState));
  } catch (e) {
    console.error('Error saving user state:', e);
  }
}

// Function to save order status
function saveOrderStatus() {
  try {
    fs.writeFileSync(orderStatusFile, JSON.stringify(orderStatus));
  } catch (e) {
    console.error('Error saving order status:', e);
  }
}

// Track wrong input attempts and message history
const wrongInputCount = {};
const messageHistory = {};

// Generate unique order ID
function generateOrderId() {
  return 'ORD' + Date.now() + Math.random().toString(36).substr(2, 5).toUpperCase();
}

// Input validation function
function isValidChoice(input, min, max) {
  const num = parseInt(input);
  return !isNaN(num) && num >= min && num <= max;
}

// ===== IMPROVED: Detect services in Stage 0 (Main Menu) =====
function detectMainServicesFromInput(input) {
  const services = {
    '1': 'instagram',
    '2': 'facebook', 
    '3': 'tiktok',
    '4': 'youtube',
    '5': 'ads',
    '6': 'website',
    'instagram': ['instagram', 'ig', 'insta'],
    'facebook': ['facebook', 'fb'],
    'tiktok': ['tiktok', 'tik tok', 'tt'],
    'youtube': ['youtube', 'yt'],
    'ads': ['ads', 'advertising', 'advertise'],
    'website': ['website', 'web', 'site']
  };
  
  const detectedServices = new Set();
  const lowerInput = input.toLowerCase();
  
  // Check for multiple numbers (1,2,3 or 1 2 3)
  const numberMatches = lowerInput.match(/\b[1-6]\b/g);
  if (numberMatches) {
    numberMatches.forEach(num => {
      if (services[num]) {
        detectedServices.add(services[num]);
      }
    });
  }
  
  // Check for service names
  for (const [service, keywords] of Object.entries(services)) {
    if (keywords && Array.isArray(keywords)) {
      for (const keyword of keywords) {
        if (lowerInput.includes(keyword)) {
          detectedServices.add(service);
          break;
        }
      }
    }
  }
  
  return Array.from(detectedServices);
}

// ===== IMPROVED: Detect service-specific sub-services =====
function detectSubServicesFromInput(input, currentService) {
  const subServices = {
    'instagram': {
      '1': 'followers',
      '2': 'likes', 
      '3': 'views',
      '4': 'bulletik',
      'followers': ['followers', 'follower', 'follow'],
      'likes': ['likes', 'like'],
      'views': ['views', 'view'],
      'bulletik': ['bulletik', 'meta', 'verified', 'meta verified']
    },
    'facebook': {
      '1': 'profile followers',
      '2': 'page followers', 
      '3': 'video likes',
      '4': 'video views',
      '5': 'post comments',
      'profile followers': ['profile followers', 'profile follower', 'profile'],
      'page followers': ['page followers', 'page follower', 'page'],
      'video likes': ['video likes', 'video like'],
      'video views': ['video views', 'video view'],
      'post comments': ['post comments', 'comments', 'comment']
    },
    'tiktok': {
      '1': 'followers',
      '2': 'likes',
      '3': 'views',
      '4': 'comments',
      '5': 'monetization',
      '6': 'uk account'
    },
    'youtube': {
      '1': 'subscribers',
      '2': 'likes',
      '3': 'views',
      '4': 'watch time',
      '5': 'monetization'
    }
  };

  if (!currentService || !subServices[currentService]) {
    return [];
  }

  const detectedSubServices = new Set();
  const lowerInput = input.toLowerCase();
  
  // Check for multiple numbers (1,2,3 or 1 2 3)
  const numberMatches = lowerInput.match(/\b[1-6]\b/g);
  if (numberMatches) {
    numberMatches.forEach(num => {
      if (subServices[currentService][num]) {
        detectedSubServices.add(subServices[currentService][num]);
      }
    });
  }
  
  // Check for sub-service names
  for (const [key, keywords] of Object.entries(subServices[currentService])) {
    if (keywords && Array.isArray(keywords)) {
      for (const keyword of keywords) {
        if (lowerInput.includes(keyword)) {
          detectedSubServices.add(key);
          break;
        }
      }
    }
  }
  
  return Array.from(detectedSubServices);
}

// Detect price-related keywords
function isPriceQuery(message) {
  const priceKeywords = ['price', 'rate', 'cost', 'charges', 'how much', 'kitne', 'daam', 'رقم', 'قیمت'];
  return priceKeywords.some(keyword => message.toLowerCase().includes(keyword));
}

// Detect trust-related keywords
function isTrustKeyword(message) {
  const trustKeywords = ['trust', 'secm', 'garnti', 'real', 'guarantee', 'sach', 'asli', 'verify', 'certificate', 'document', 'proof', 'authentic'];
  return trustKeywords.some(keyword => message.toLowerCase().includes(keyword));
}

// Detect order status keywords
function isOrderStatusQuery(message) {
  const statusKeywords = ['status', 'order', 'track', 'update', 'حالة', 'طلب', 'order status', 'track order'];
  return statusKeywords.some(keyword => message.toLowerCase().includes(keyword));
}

// Detect ad-related messages
function isAdMessage(message) {
  const adKeywords = ['more info', 'information', 'details', 'ad', 'advertisement', 'promotion', 'get started'];
  return adKeywords.some(keyword => message.toLowerCase().includes(keyword));
}

// Function to send FBR document via Google Drive link
async function sendFBRDocument(user) {
  try {
    const pdfLink = "https://drive.google.com/uc?export=download&id=15XAQSq6jEh7ZxtXG2uiOWs_qtSb7V5Lf";
    
    await client.sendMessage(user,
      `🏢 *RAI MARKETING AGENCY - GOVERNMENT VERIFICATION*\n\n` +
      `✅ *FBR Registered Business* 📋\n` +
      `📄 Registration No: 3650225567737\n` +
      `📋 Reference No: 9623915-8\n` +
      `🏛️ Tax Office: RTO SAHIWAL\n` +
      `📅 Registered On: 07-JUN-2022\n` +
      `📊 Registration Status: ACTIVE ✅\n\n` +
      `📎 *Download Official FBR Document:*\n` +
      `${pdfLink}\n\n` +
      `🔒 *Why Trust Us?*\n` +
      `• Government Registered Business ✅\n` +
      `• FBR Tax Compliant ✅\n` +
      `• 1000+ Satisfied Customers 🌟\n` +
      `• 2+ Years in Business 📅\n` +
      `• Instant Customer Support ⚡\n` +
      `• Money-Back Guarantee 💰\n\n` +
      `📞 *Verification Contacts:*\n` +
      `• Owner: Shafqat abbas - 0327-1759267\n` +
      `• Manager: Shafqat Abbas - 0327-1759267\n\n` +
      `Type 'menu' to return to main menu.`
    );
    
  } catch (error) {
    console.error('Error sending PDF:', error);
    await client.sendMessage(user,
      `❌ Unable to send document at the moment.\n` +
      `Please contact us directly at 0327-1759267 for verification documents.`
    );
  }
}

// ===== NEW: Function to handle service selection in Stage 0 =====
async function handleMainServiceSelection(user, serviceNames) {
  if (serviceNames.length === 0) return false;
  
  // If multiple services, show message
  if (serviceNames.length > 1) {
    await client.sendMessage(user,
      `🔄 *Multiple Services Selected*\n\n` +
      `I'm showing you the services for: ${serviceNames.map(s => s.toUpperCase()).join(', ')}\n` +
      `Please wait...`
    );
  }
  
  // Show service menu for each service
  for (const serviceName of serviceNames) {
    await sendServiceMenu(user, serviceName);
    
    // Small delay between multiple services
    if (serviceNames.length > 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  
  // If only one service, move to stage 1
  if (serviceNames.length === 1) {
    userState[user] = { 
      stage: 1, 
      service: serviceNames[0], 
      lastActivity: Date.now(),
      serviceSelected: true
    };
  } else {
    // For multiple services, stay at main menu but show selection hint
    await client.sendMessage(user,
      `📝 *Please select one service to proceed*\n\n` +
      `Type the service number or name to continue.`
    );
  }
  
  wrongInputCount[user] = 0;
  saveUserState();
  return true;
}

// ===== Function to send service menu =====
async function sendServiceMenu(user, serviceName) {
  switch (serviceName) {
    case "instagram":
      await client.sendMessage(user, `📱 *Instagram Services*\n\n1️⃣ Instagram Followers\n2️⃣ Instagram Likes\n3️⃣ Instagram Views\n4️⃣ Instagram Bulletik (Meta Verified)\n\nPlease select 1-4 for pricing details or type the service name.`);
      break;
    case "facebook":
      await client.sendMessage(user, `📘 *Facebook Services*\n\n1️⃣ Facebook Profile Followers\n2️⃣ Facebook Page Followers + Likes\n3️⃣ Facebook Video Likes\n4️⃣ Facebook Video Views\n5️⃣ Facebook Post Comments\n\nPlease select 1-5 for pricing details or type the service name.`);
      break;
    case "tiktok":
      await client.sendMessage(user, `🎵 *TikTok Services*\n\n1️⃣ TikTok Followers\n2️⃣ TikTok Likes\n3️⃣ TikTok Views\n4️⃣ TikTok Comments\n5️⃣ TikTok Monetization Services\n6️⃣ TikTok UK Account Creation\n\nPlease select 1-6 for pricing details.`);
      break;
    case "youtube":
      await client.sendMessage(user, `▶️ *YouTube Services*\n\n1️⃣ YouTube Subscribers\n2️⃣ YouTube Likes\n3️⃣ YouTube Views\n4️⃣ YouTube Watch Time\n5️⃣ YouTube Monetization\n\nPlease select 1-5 for pricing details.`);
      break;
    case "ads":
      await client.sendMessage(user, `📢 *Ads Services*\n\n1️⃣ Facebook Ads\n2️⃣ Instagram Ads\n3️⃣ Google Ads\n4️⃣ TikTok Ads\n\nPlease select 1-4 for pricing details.`);
      break;
    case "website":
      await client.sendMessage(user, `🌐 *Website Development*\n\n1️⃣ Business Website\n2️⃣ E-Commerce Website\n3️⃣ Portfolio Website\n4️⃣ Blogging Website\n5️⃣ Custom Website\n\nPlease select 1-5 for pricing details.`);
      break;
  }
}

// ===== Function to handle service-specific sub-services =====
async function handleServiceSubServices(user, serviceName, subServiceInput) {
  const detectedSubServices = detectSubServicesFromInput(subServiceInput, serviceName);
  
  if (detectedSubServices.length === 0) {
    return false;
  }
  
  // Send processing message for multiple sub-services
  if (detectedSubServices.length > 1) {
    await client.sendMessage(user,
      `🔄 *Multiple Services Selected*\n\n` +
      `I'm showing you the price lists for: ${detectedSubServices.join(', ')}\n` +
      `Please wait...`
    );
  }
  
  // Send lists for each sub-service
  for (const subService of detectedSubServices) {
    await sendSubServiceList(user, serviceName, subService);
    
    // Small delay between multiple lists
    if (detectedSubServices.length > 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  
  // Store multiple lists info for order clarification
  if (detectedSubServices.length > 1) {
    userState[user].multipleLists = detectedSubServices;
    userState[user].stage = 2.5; // Special stage for multiple lists
  } else {
    // For single sub-service, proceed normally
    userState[user].stage = 2;
    userState[user].subService = detectedSubServices[0];
    userState[user].multipleLists = null;
  }
  
  wrongInputCount[user] = 0;
  saveUserState();
  return true;
}

// ===== Function to send sub-service list =====
async function sendSubServiceList(user, serviceName, subService) {
  switch (serviceName) {
    case "instagram":
      switch (subService) {
        case "followers":
          await client.sendMessage(user, `💸 *Instagram Followers Packages*\n\n1️⃣ 1K Followers (Fake) – Rs. 850\n2️⃣ 1K Followers (20% Real + 80% Bots) – Rs. 1,250\n3️⃣ 1K Followers (50% Real + 50% Bots) – Rs. 1,800\n4️⃣ 1K Followers (100% Real) – Rs. 2,500\n5️⃣ 1K Followers (Pakistani) – Rs. 3,200\n6️⃣ 1K Followers (Organic & Active) – Rs. 4,000\n7️⃣ 1K Followers (Location-Based) – Rs. 5,500\n8️⃣ 1K Followers (USA) – Rs. 5,999\n9️⃣ 1K Followers (Interest-Based) – Rs. 6,500\n🔟 1K Followers (Single City) – Rs. 7,500`);
          break;
        case "likes":
          await client.sendMessage(user, `📦 *Instagram Likes Packages*\n\n1️⃣ 1K Likes (Fake) – Rs. 500\n2️⃣ 1K Likes (Real) – Rs. 650\n3️⃣ 1K Likes (Ads) – Rs. 850`);
          break;
        case "views":
          await client.sendMessage(user, `📦 *Instagram Views Packages*\n\n1️⃣ 1K Views (Fake) – Rs. 350\n2️⃣ 1K Views (Real) – Rs. 450\n3️⃣ 1K Views (Ads) – Rs. 500`);
          break;
        case "bulletik":
          await client.sendMessage(user, `📢 *Instagram Bulletik / Meta Verified Service*\n\n✅ 1 Month – Rs. 5,000\n✅ Renewal – Rs. 2,500`);
          break;
      }
      break;
      
    case "facebook":
      switch (subService) {
        case "profile followers":
          await client.sendMessage(user, `📌 *Facebook Profile Followers*\n\n1️⃣ 1K Followers (Fake) – Rs. 950\n2️⃣ 1K Followers (Ads) – Rs. 1,800\n3️⃣ 1K Followers (Location-Based) – Rs. 2,000\n4️⃣ 1K Followers (Interest-Based) – Rs. 2,500`);
          break;
        case "page followers":
          await client.sendMessage(user, `📌 *Facebook Page Followers + Likes*\n\n1️⃣ 1K (Fake) – Rs. 1,250\n2️⃣ 1K (Real Active) – Rs. 1,800\n3️⃣ 1K (Pakistani) – Rs. 2,500`);
          break;
        case "video likes":
          await client.sendMessage(user, `📌 *Facebook Video Likes*\n\n1️⃣ 1K Likes (Fake) – Rs. 500\n2️⃣ 1K Likes (Real) – Rs. 750\n3️⃣ 1K Likes (Active) – Rs. 950\n4️⃣ 1K Likes (Pakistani) – Rs. 1,250`);
          break;
        case "video views":
          await client.sendMessage(user, `📌 *Facebook Video Views*\n\n1️⃣ 1K Views (Fake) – Rs. 450\n2️⃣ 2K Views (Fake) – Rs. 900\n3️⃣ 5K Views (Fake) – Rs. 2,250\n4️⃣ 10K Views (Fake) – Rs. 4,500\n5️⃣ 1K Views (Real) – Rs. 500\n6️⃣ 2K Views (Real) – Rs. 1,000\n7️⃣ 5K Views (Real) – Rs. 2,500\n8️⃣ 10K Views (Real) – Rs. 5,000`);
          break;
        case "post comments":
          await client.sendMessage(user, `📌 *Facebook Post Comments*\n\n1️⃣ 1K Comments – Rs. 1,800\n2️⃣ 2K Comments – Rs. 3,600\n3️⃣ 3K Comments – Rs. 5,400\n4️⃣ 4K Comments – Rs. 7,200\n5️⃣ 5K Comments – Rs. 9,000`);
          break;
      }
      break;
  }
}

// Function to handle order status check - IMPROVED
async function handleOrderStatus(user, message) {
  // Only show status if user explicitly asks for it
  if (!isOrderStatusQuery(message)) {
    return false;
  }

  const userOrders = Object.entries(orderStatus)
    .filter(([orderId, order]) => order.user === user)
    .map(([orderId, order]) => order);

  if (userOrders.length === 0) {
    await client.sendMessage(user,
      `📦 *Order Status*\n\n` +
      `No orders found for your number.\n` +
      `To place a new order, type 'menu' or select a service.`
    );
    return true;
  }

  let statusMessage = `📦 *Your Orders Status - Rai Marketing Agency*\n\n`;
  
  userOrders.forEach((order, index) => {
    const statusEmoji = order.status === 'completed' ? '✅' : 
                       order.status === 'in progress' ? '🔄' : '⏳';
    
    statusMessage += `*Order ${index + 1}:*\n`;
    statusMessage += `📋 *Order ID:* ${order.orderId}\n`;
    statusMessage += `🛍️ *Service:* ${order.service} - ${order.subService || order.package}\n`;
    statusMessage += `📊 *Status:* ${statusEmoji} ${order.status.toUpperCase()}\n`;
    statusMessage += `📅 *Date:* ${order.date}\n`;
    
    if (order.status === 'pending') {
      statusMessage += `💡 *Note:* Please complete payment to start processing\n\n`;
    } else if (order.status === 'in progress') {
      statusMessage += `💡 *Note:* Your order is being processed\n\n`;
    } else {
      statusMessage += `💡 *Note:* Order completed successfully\n\n`;
    }
  });

  statusMessage += `📞 *For order updates, contact:* 0327-1759267`;
  
  await client.sendMessage(user, statusMessage);
  return true;
}

// Function to handle wrong input
async function handleWrongInput(user, currentMessage = '') {
  if (!wrongInputCount[user]) wrongInputCount[user] = 0;
  wrongInputCount[user]++;
  
  // Check if this is duplicate message
  if (messageHistory[user] && messageHistory[user].lastMessage === currentMessage && 
      Date.now() - messageHistory[user].lastMessageTime < 5000) {
    console.log('Duplicate message detected, skipping response');
    return;
  }
  
  // Update message history
  messageHistory[user] = {
    lastMessage: currentMessage,
    lastMessageTime: Date.now()
  };

  if (wrongInputCount[user] >= 3) {
    await client.sendMessage(user,
      `❌ It seems you're having trouble. Please select from the options below:\n\n` +
      `🟢 *Main Menu* - Type 'menu'\n` +
      `👨‍💼 *Live Agent* - Type 'agent' or call 0327-1759267\n` +
      `❓ *Help* - Type 'help'\n` +
      `📦 *Order Status* - Type 'status'\n\n` +
      `We're here to help you! 😊`
    );
    wrongInputCount[user] = 0;
  } else {
    await client.sendMessage(user,
      `❌ Invalid input. Please select a valid option from the menu.\n` +
      `Type 'menu' to see main options or 'help' for assistance.`
    );
  }
}

// Function to handle ad messages specifically
async function handleAdMessage(user, message) {
  console.log('Handling ad message from user:', user);
  
  // Send welcome message for ad clicks
  await client.sendMessage(user,
    `🎉 *Welcome to Rai Marketing Agency!*\n\n` +
    `Thank you for showing interest in our services through the ad. We're excited to help you grow your social media presence! 🚀\n\n` +
    `🤖 *I'm RAI Assistant*, your automated helper. Let me show you what we offer:`
  );
  
  // Send main menu after a short delay
  setTimeout(async () => {
    await sendMainMenu(user);
  }, 1000);
  
  // Reset user state
  userState[user] = { 
    stage: 0, 
    service: null, 
    subService: null,
    lastActivity: Date.now(),
    cameFromAd: true
  };
  saveUserState();
}

// ===== NEW: IMPROVED Order Clarification with Number & Name Support =====
async function handleOrderClarification(user, packageNumber) {
  if (!userState[user].multipleLists || userState[user].multipleLists.length <= 1) {
    return false;
  }

  const lists = userState[user].multipleLists;
  let clarificationMessage = `❓ *Order Clarification Needed*\n\n`;
  clarificationMessage += `You selected package ${packageNumber}, but we showed you multiple services:\n\n`;
  
  // Show both numbers and names for each list
  lists.forEach((list, index) => {
    clarificationMessage += `${index + 1}. ${userState[user].service} ${list}\n`;
  });
  
  clarificationMessage += `\nPlease specify which service you want to order:\n`;
  clarificationMessage += `(Type number 1, 2, 3 OR service name like "followers", "likes")`;
  
  await client.sendMessage(user, clarificationMessage);
  
  // Store the pending package for later
  userState[user].pendingPackage = packageNumber;
  userState[user].stage = 3; // Special stage for clarification
  saveUserState();
  
  return true;
}

// ===== NEW: Function to process clarification response =====
async function processClarificationResponse(user, response) {
  const lists = userState[user].multipleLists;
  let selectedSubService = null;

  // Check if response is a number
  if (isValidChoice(response, 1, lists.length)) {
    const selectedIndex = parseInt(response) - 1;
    selectedSubService = lists[selectedIndex];
  } 
  // Check if response matches any sub-service name
  else {
    const detectedSubServices = detectSubServicesFromInput(response, userState[user].service);
    if (detectedSubServices.length > 0) {
      selectedSubService = detectedSubServices[0];
    }
  }

  if (selectedSubService) {
    userState[user].subService = selectedSubService;
    userState[user].stage = 4;
    
    // Process the order with the clarified service
    await processOrderConfirmation(user, userState[user].pendingPackage);
    return true;
  }

  return false;
}

// ===== UPDATED: Function to handle package selection with clarification =====
async function handlePackageSelection(user, packageNumber) {
  // Check if we need clarification for multiple lists
  if (await handleOrderClarification(user, packageNumber)) {
    return;
  }

  // Proceed with normal order if no clarification needed
  await processOrderConfirmation(user, packageNumber);
}

// ===== NEW: Function to process order confirmation =====
async function processOrderConfirmation(user, packageNumber) {
  userState[user].stage = 4;
  userState[user].selectedPackage = packageNumber;
  userState[user].orderId = generateOrderId();
  
  // Save order to orderStatus with proper details
  orderStatus[userState[user].orderId] = {
    user: user,
    service: userState[user].service,
    subService: userState[user].subService || userState[user].multipleLists?.[0],
    package: userState[user].selectedPackage,
    status: 'pending',
    date: new Date().toLocaleDateString(),
    amount: 'To be confirmed',
    orderTime: new Date().toISOString()
  };
  saveOrderStatus();
  
  // UPDATED PAYMENT METHODS
  await client.sendMessage(user, 
    `✅ *Your order has been received!*\n\n` +
    `📋 *Order ID:* ${userState[user].orderId}\n` +
    `🛍️ *Service:* ${userState[user].service} ${userState[user].subService || ''}\n` +
    `📦 *Package:* ${userState[user].selectedPackage}\n` +
    `📌 Please send your Profile/Video Link.\n\n` +
    `💳 *Payment Methods*\n\n` +
    `🏢 *RAI MARKETING AGENCY* (FBR Registered: 3650225567737)\n\n` +
    `📱 *JazzCash Business*\n` +
    `🏷️ Till ID: 981373075\n` +
    `📞 Mobile: 0341 1492488\n\n` +
    `🏦 *Bank Transfer Options*\n` +
    `Account Name: Shafqat Abbas\n\n` +
    `✅ JS Bank – Account Number: 03166025651\n` +
    `➡ IBAN: PK19JSBL9999903166025651\n\n` +
    `📸 Please send a *screenshot* once the payment is completed.`
  );
  
  wrongInputCount[user] = 0;
  userState[user].multipleLists = null;
  userState[user].pendingPackage = null;
  saveUserState();
}

const client = new Client({
  authStrategy: new LocalAuth({
    clientId: "RAI_MARKETING_BOT"
  }),
  puppeteer: {
    headless: false,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  }
});

client.on('qr', (qr) => {
  console.log('QR RECEIVED');
  qrcode.generate(qr, {small: true});
});

client.on('ready', () => {
  console.log('Client is ready!');
});

// Helper functions for each service
async function sendMainMenu(user) {
  await client.sendMessage(user,
    `🤖 My name is *RAI Assistant* and I am Rai Marketing Agency's Chat Bot.\n` +
    `میں آپ کی مدد کے لیے حاضر ہوں۔ 💬\n\n` +
    `🟢 *Welcome to Rai Marketing Agency – Your Trusted Growth Partner!* 🚀\n` +
    `ہم آپ کو مختلف پلیٹ فارمز پر Services فراہم کرتے ہیں:\n\n` +
    `1️⃣ Instagram Services\n` +
    `2️⃣ Facebook Services\n` +
    `3️⃣ TikTok Services\n` +
    `4️⃣ YouTube Services\n` +
    `5️⃣ Ads Services (Facebook, Instagram, Google, TikTok)\n` +
    `6️⃣ Website Development\n\n` +
    `0️⃣ Live Agent Support\n` +
    `📦 Type 'status' for order status\n` +
    `🔍 Type 'help' for assistance\n` +
    `🏢 Type 'verify' for company verification\n\n` +
    `براہ کرم اپنی مطلوبہ سروس منتخب کریں (1–6 میں سے نمبر لکھیں) ⬇️`
  );
}

// Service handling functions
async function handleInstagramServices(user, msg) {
  // Try to handle sub-service detection first
  if (await handleServiceSubServices(user, "instagram", msg)) {
    return;
  }

  // Fallback to traditional number-based handling
  if (!isValidChoice(msg, 1, 4)) {
    await client.sendMessage(user, "❌ Invalid choice. Please enter a number between 1-4.");
    return;
  }

  userState[user].stage = 2;
  userState[user].subService = msg;
  
  switch (msg) {
    case "1":
      await client.sendMessage(user, `💸 *Instagram Followers Packages*\n\n1️⃣ 1K Followers (Fake) – Rs. 850\n2️⃣ 1K Followers (20% Real + 80% Bots) – Rs. 1,250\n3️⃣ 1K Followers (50% Real + 50% Bots) – Rs. 1,800\n4️⃣ 1K Followers (100% Real) – Rs. 2,500\n5️⃣ 1K Followers (Pakistani) – Rs. 3,200\n6️⃣ 1K Followers (Organic & Active) – Rs. 4,000\n7️⃣ 1K Followers (Location-Based) – Rs. 5,500\n8️⃣ 1K Followers (USA) – Rs. 5,999\n9️⃣ 1K Followers (Interest-Based) – Rs. 6,500\n🔟 1K Followers (Single City) – Rs. 7,500`);
      break;
    case "2":
      await client.sendMessage(user, `📦 *Instagram Likes Packages*\n\n1️⃣ 1K Likes (Fake) – Rs. 500\n2️⃣ 1K Likes (Real) – Rs. 650\n3️⃣ 1K Likes (Ads) – Rs. 850`);
      break;
    case "3":
      await client.sendMessage(user, `📦 *Instagram Views Packages*\n\n1️⃣ 1K Views (Fake) – Rs. 350\n2️⃣ 1K Views (Real) – Rs. 450\n3️⃣ 1K Views (Ads) – Rs. 500`);
      break;
    case "4":
      await client.sendMessage(user, `📢 *Instagram Bulletik / Meta Verified Service*\n\n✅ 1 Month – Rs. 5,000\n✅ Renewal – Rs. 2,500`);
      break;
  }
  saveUserState();
}

async function handleFacebookServices(user, msg) {
  // Try to handle sub-service detection first
  if (await handleServiceSubServices(user, "facebook", msg)) {
    return;
  }

  if (!isValidChoice(msg, 1, 5)) {
    await client.sendMessage(user, "❌ Invalid choice. Please enter a number between 1-5.");
    return;
  }

  userState[user].stage = 2;
  userState[user].subService = msg;
  
  switch (msg) {
    case "1":
      await client.sendMessage(user, `📌 *Facebook Profile Followers*\n\n1️⃣ 1K Followers (Fake) – Rs. 950\n2️⃣ 1K Followers (Ads) – Rs. 1,800\n3️⃣ 1K Followers (Location-Based) – Rs. 2,000\n4️⃣ 1K Followers (Interest-Based) – Rs. 2,500`);
      break;
    case "2":
      await client.sendMessage(user, `📌 *Facebook Page Followers + Likes*\n\n1️⃣ 1K (Fake) – Rs. 1,250\n2️⃣ 1K (Real Active) – Rs. 1,800\n3️⃣ 1K (Pakistani) – Rs. 2,500`);
      break;
    case "3":
      await client.sendMessage(user, `📌 *Facebook Video Likes*\n\n1️⃣ 1K Likes (Fake) – Rs. 500\n2️⃣ 1K Likes (Real) – Rs. 750\n3️⃣ 1K Likes (Active) – Rs. 950\n4️⃣ 1K Likes (Pakistani) – Rs. 1,250`);
      break;
    case "4":
      await client.sendMessage(user, `📌 *Facebook Video Views*\n\n1️⃣ 1K Views (Fake) – Rs. 450\n2️⃣ 2K Views (Fake) – Rs. 900\n3️⃣ 5K Views (Fake) – Rs. 2,250\n4️⃣ 10K Views (Fake) – Rs. 4,500\n5️⃣ 1K Views (Real) – Rs. 500\n6️⃣ 2K Views (Real) – Rs. 1,000\n7️⃣ 5K Views (Real) – Rs. 2,500\n8️⃣ 10K Views (Real) – Rs. 5,000`);
      break;
    case "5":
      await client.sendMessage(user, `📌 *Facebook Post Comments*\n\n1️⃣ 1K Comments – Rs. 1,800\n2️⃣ 2K Comments – Rs. 3,600\n3️⃣ 3K Comments – Rs. 5,400\n4️⃣ 4K Comments – Rs. 7,200\n5️⃣ 5K Comments – Rs. 9,000`);
      break;
  }
  saveUserState();
}

async function handleTikTokServices(user, msg) {
  if (!isValidChoice(msg, 1, 6)) {
    await client.sendMessage(user, "❌ Invalid choice. Please enter a number between 1-6.");
    return;
  }

  userState[user].stage = 2;
  userState[user].subService = msg;
  
  switch (msg) {
    case "1":
      await client.sendMessage(user, `📌 *TikTok Followers*\n\n1️⃣ 1K Followers – Rs. 1,800\n2️⃣ 2K Followers – Rs. 3,600\n3️⃣ 3K Followers – Rs. 5,400\n4️⃣ 5K Followers – Rs. 9,000\n5️⃣ 10K Followers – Rs. 18,000`);
      break;
    case "2":
      await client.sendMessage(user, `📌 *TikTok Likes*\n\n1️⃣ 1K Likes – Rs. 500\n2️⃣ 2K Likes – Rs. 1,000\n3️⃣ 5K Likes – Rs. 2,500\n4️⃣ 10K Likes – Rs. 5,000`);
      break;
    case "3":
      await client.sendMessage(user, `📌 *TikTok Views*\n\n1️⃣ 1K Views – Rs. 450\n2️⃣ 2K Views – Rs. 900\n3️⃣ 5K Views – Rs. 2,250\n4️⃣ 10K Views – Rs. 4,500`);
      break;
    case "4":
      await client.sendMessage(user, `📌 *TikTok Comments*\n\n1️⃣ 1K Comments – Rs. 1,800\n2️⃣ 2K Comments – Rs. 3,600\n3️⃣ 5K Comments – Rs. 9,000\n4️⃣ 10K Comments – Rs. 18,000`);
      break;
    case "5":
      await client.sendMessage(user, `📌 *TikTok Monetization*\n\n1️⃣ Basic Setup – Rs. 8,000\n2️⃣ Full Package – Rs. 15,000\n3️⃣ Optimization + Monetization – Rs. 25,000`);
      break;
    case "6":
      await client.sendMessage(user, `📌 *TikTok UK Account Creation*\n\n1️⃣ Fresh UK Account – Rs. 3,500\n2️⃣ Verified UK Account – Rs. 7,000\n3️⃣ Business UK Account – Rs. 10,000`);
      break;
  }
  saveUserState();
}

async function handleYouTubeServices(user, msg) {
  if (!isValidChoice(msg, 1, 5)) {
    await client.sendMessage(user, "❌ Invalid choice. Please enter a number between 1-5.");
    return;
  }

  userState[user].stage = 2;
  userState[user].subService = msg;
  
  switch (msg) {
    case "1":
      await client.sendMessage(user, `📌 *YouTube Subscribers*\n\n1️⃣ 1K Subscribers (Fake) – Rs. 2,500\n2️⃣ 1K Subscribers (Real) – Rs. 4,500\n3️⃣ 1K Subscribers (Active) – Rs. 6,000\n4️⃣ 1K Subscribers (Pakistani) – Rs. 6,500`);
      break;
    case "2":
      await client.sendMessage(user, `📌 *YouTube Likes*\n\n1️⃣ 1K Likes (Fake) – Rs. 500\n2️⃣ 1K Likes (Real) – Rs. 650\n3️⃣ 1K Likes (Pakistani/Ads) – Rs. 1,000`);
      break;
    case "3":
      await client.sendMessage(user, `📌 *YouTube Views*\n\n1️⃣ 1K Views (Fake) – Rs. 800\n2️⃣ 1K Views (Real) – Rs. 1,490\n3️⃣ 1K Views (Ads) – Rs. 2,500\n4️⃣ 1K Views (Pakistani Organic) – Rs. 3,500`);
      break;
    case "4":
      await client.sendMessage(user, `📌 *YouTube Watch Time*\n\n1️⃣ Complete 4,000 Hours – Rs. 12,500`);
      break;
    case "5":
      await client.sendMessage(user, `📌 *YouTube Monetization*\n\n1️⃣ Subscribers + Watch Time – Rs. 25,000`);
      break;
  }
  saveUserState();
}

async function handleAdsServices(user, msg) {
  if (!isValidChoice(msg, 1, 4)) {
    await client.sendMessage(user, "❌ Invalid choice. Please enter a number between 1-4.");
    return;
  }

  userState[user].stage = 2;
  userState[user].subService = msg;
  
  await client.sendMessage(user,
    `📝 Please provide the following details in one reply:\n\n` +
    `1️⃣ Ad Objective / Purpose (Brand Awareness / Engagement / Leads / Sales / Other)\n` +
    `2️⃣ Product / Service Details\n` +
    `3️⃣ Target Country\n` +
    `4️⃣ Ad Duration (e.g., 1 day, 5 days, 1 month)\n` +
    `5️⃣ Budget (e.g., Rs. 5,000)\n` +
    `6️⃣ Traffic / Leads Source (Website / WhatsApp / Instagram)\n` +
    `7️⃣ Creative Type (Do you have video/post or should we create?)\n` +
    `8️⃣ Page / Account (Do you have it or should we create it?)`
  );
  saveUserState();
}

async function handleWebsiteServices(user, msg) {
  if (!isValidChoice(msg, 1, 5)) {
    await client.sendMessage(user, "❌ Invalid choice. Please enter a number between 1-5.");
    return;
  }

  await client.sendMessage(user,
    `🤝 Great Choice Sir!\n` +
    `We will connect you with our Live Agent shortly.\n` +
    `Please wait a moment, once the agent is free you will receive a call or message. 📞💬`
  );
}

client.on('message', async message => {
  try {
    const msg = message.body ? message.body.toLowerCase().trim() : '';
    const user = message.from;

    // Skip if message is empty or from status broadcast
    if (!msg || message.from === 'status@broadcast') {
      return;
    }

    // Initialize user state if not exists
    if (!userState[user]) {
      userState[user] = { 
        stage: 0, 
        service: null, 
        subService: null,
        orderId: null,
        lastActivity: Date.now(),
        messageCount: 0,
        multipleLists: null,
        pendingPackage: null
      };
    } else {
      userState[user].lastActivity = Date.now();
    }

    // Track message count for this user
    userState[user].messageCount = (userState[user].messageCount || 0) + 1;

    // Handle duplicate message prevention
    if (messageHistory[user] && messageHistory[user].lastMessage === msg && 
        Date.now() - messageHistory[user].lastMessageTime < 3000) {
      console.log('Duplicate message detected within 3 seconds, skipping response');
      return;
    }

    // Update message history
    messageHistory[user] = {
      lastMessage: msg,
      lastMessageTime: Date.now()
    };

    // Special handling for ad messages
    if (userState[user].messageCount === 1 && isAdMessage(msg)) {
      console.log('First message from ad detected');
      await handleAdMessage(user, msg);
      return;
    }

    // ===== Handle order status queries FIRST =====
    if (isOrderStatusQuery(msg)) {
      if (await handleOrderStatus(user, msg)) {
        return;
      }
    }

    // Handle trust keywords
    if (isTrustKeyword(msg)) {
      await sendFBRDocument(user);
      return;
    }

    // Help command
    if (msg === 'help' || msg === '?') {
      await client.sendMessage(user,
        `❓ *Need Help?*\n\n` +
        `Here's how I can assist you:\n\n` +
        `🟢 *Main Menu* - Type 'menu'\n` +
        `👨‍💼 *Live Agent* - Type 'agent' or call 0327-1759267\n` +
        `🏢 *Verify Company* - Type 'verify'\n` +
        `💰 *Check Prices* - Ask about any service pricing\n` +
        `📦 *Order Status* - Type 'status'\n\n` +
        `I'm here to help 24/7! 😊`
      );
      return;
    }

    // Live agent request
    if (msg === 'agent' || msg === 'support' || msg === 'live agent' || msg === '0') {
      await client.sendMessage(user,
        `👨‍💼 *Connecting to Live Agent*\n\n` +
        `Please wait while we connect you with our support team.\n` +
        `You will receive a call/message shortly.\n\n` +
        `📞 *Immediate Assistance:* 0327-1759267\n` +
        `⏰ *Response Time:* Within 5 minutes\n\n` +
        `In the meantime, you can continue browsing our services.`
      );
      return;
    }

    // Trust verification
    if (msg === 'verify' || msg === 'trust' || msg === 'company' || msg === 'real') {
      await sendFBRDocument(user);
      return;
    }

    // Main menu request
    if (msg === 'menu' || msg === 'main' || msg === 'home') {
      userState[user] = { 
        stage: 0, 
        service: null, 
        subService: null,
        lastActivity: Date.now(),
        messageCount: userState[user].messageCount,
        multipleLists: null,
        pendingPackage: null
      };
      await sendMainMenu(user);
      saveUserState();
      return;
    }

    // ===== Stage 3: Handle order clarification with NUMBER & NAME support =====
    if (userState[user].stage === 3 && userState[user].pendingPackage) {
      if (await processClarificationResponse(user, msg)) {
        return;
      } else {
        await handleWrongInput(user, msg);
      }
      return;
    }

    // ===== Stage 0: Handle service detection in MAIN MENU =====
    if (userState[user].stage === 0) {
      const detectedServices = detectMainServicesFromInput(msg);
      if (detectedServices.length > 0) {
        await handleMainServiceSelection(user, detectedServices);
        return;
      }

      // Traditional number-based handling
      if (!isValidChoice(msg, 1, 6)) {
        await handleWrongInput(user, msg);
        return;
      }

      switch (msg) {
        case "1":
          userState[user] = { stage: 1, service: "instagram", lastActivity: Date.now() };
          await client.sendMessage(user, `📱 *Instagram Services*\n\n1️⃣ Instagram Followers\n2️⃣ Instagram Likes\n3️⃣ Instagram Views\n4️⃣ Instagram Bulletik (Meta Verified)\n\nPlease select 1-4 for pricing or type the service name.`);
          break;
        case "2":
          userState[user] = { stage: 1, service: "facebook", lastActivity: Date.now() };
          await client.sendMessage(user, `📘 *Facebook Services*\n\n1️⃣ Facebook Profile Followers\n2️⃣ Facebook Page Followers + Likes\n3️⃣ Facebook Video Likes\n4️⃣ Facebook Video Views\n5️⃣ Facebook Post Comments\n\nPlease select 1-5 for pricing or type the service name.`);
          break;
        case "3":
          userState[user] = { stage: 1, service: "tiktok", lastActivity: Date.now() };
          await client.sendMessage(user, `🎵 *TikTok Services*\n\n1️⃣ TikTok Followers\n2️⃣ TikTok Likes\n3️⃣ TikTok Views\n4️⃣ TikTok Comments\n5️⃣ TikTok Monetization Services\n6️⃣ TikTok UK Account Creation\n\nPlease select 1-6 for pricing.`);
          break;
        case "4":
          userState[user] = { stage: 1, service: "youtube", lastActivity: Date.now() };
          await client.sendMessage(user, `▶️ *YouTube Services*\n\n1️⃣ YouTube Subscribers\n2️⃣ YouTube Likes\n3️⃣ YouTube Views\n4️⃣ YouTube Watch Time\n5️⃣ YouTube Monetization\n\nPlease select 1-5 for pricing.`);
          break;
        case "5":
          userState[user] = { stage: 1, service: "ads", lastActivity: Date.now() };
          await client.sendMessage(user, `📢 *Ads Services – Submenu*\n\n1️⃣ Facebook Ads\n2️⃣ Instagram Ads\n3️⃣ Google Ads\n4️⃣ TikTok Ads\n\nPlease type the number to select a specific Ads service.`);
          break;
        case "6":
          userState[user] = { stage: 1, service: "website", lastActivity: Date.now() };
          await client.sendMessage(user, `🌐 *Website Development Services*\n\n1️⃣ Business Website\n2️⃣ E-Commerce Website\n3️⃣ Portfolio Website\n4️⃣ Blogging Website\n5️⃣ Custom Website\n\nPlease select 1-5 for pricing.`);
          break;
      }
      wrongInputCount[user] = 0;
      saveUserState();
      return;
    }

    // ===== Stage 1: Handle service-specific sub-services =====
    if (userState[user].stage === 1) {
      let handled = false;
      
      // Try to handle service-specific sub-services first
      if (userState[user].service === "instagram") {
        handled = await handleServiceSubServices(user, "instagram", msg);
      } else if (userState[user].service === "facebook") {
        handled = await handleServiceSubServices(user, "facebook", msg);
      }
      
      // If not handled by sub-service detection, use traditional method
      if (!handled) {
        switch (userState[user].service) {
          case "instagram":
            await handleInstagramServices(user, msg);
            break;
          case "facebook":
            await handleFacebookServices(user, msg);
            break;
          case "tiktok":
            await handleTikTokServices(user, msg);
            break;
          case "youtube":
            await handleYouTubeServices(user, msg);
            break;
          case "ads":
            await handleAdsServices(user, msg);
            break;
          case "website":
            await handleWebsiteServices(user, msg);
            break;
        }
      }
      return;
    }

    // ===== Stage 2 & 2.5: Handle package selection =====
    if (userState[user].stage === 2 || userState[user].stage === 2.5) {
      if (isValidChoice(msg, 1, 10)) {
        await handlePackageSelection(user, msg);
      } else {
        await handleWrongInput(user, msg);
      }
      return;
    }

    // Handle payment confirmation
    if (userState[user].stage === 4) {
      const msg = message.body ? message.body.toLowerCase() : '';
      
      if (message.hasMedia || 
          msg.includes('payment done') || 
          msg.includes('payment send') || 
          msg.includes('paid') || 
          msg.includes('payment kar di')) {
          
          // Update order status
          if (userState[user].orderId && orderStatus[userState[user].orderId]) {
            orderStatus[userState[user].orderId].status = 'in progress';
            orderStatus[userState[user].orderId].paymentDate = new Date().toLocaleDateString();
            saveOrderStatus();
          }
          
          await client.sendMessage(user, 
              `✅ Thank you for your payment!\n` +
              `We have received your payment confirmation for order ${userState[user].orderId}.\n` +
              `Your order is now being processed and will be completed within 24 hours.\n\n` +
              `For any queries, please contact us at 0327-1759267`
          );
          
          userState[user].stage = 0;
          userState[user].multipleLists = null;
          userState[user].pendingPackage = null;
          saveUserState();
      }
    }

    // Default response for unexpected messages
    await handleWrongInput(user, msg);

  } catch (error) {
    console.error('Error handling message:', error);
  }
});

client.initialize();