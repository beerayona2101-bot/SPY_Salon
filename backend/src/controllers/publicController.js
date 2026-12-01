const mongoose = require('mongoose');
const crypto = require('crypto');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Service = require('../models/Service');
const Leave = require('../models/Leave');
const Appointment = require('../models/Appointment');
const Review = require('../models/Review');
const Branch = require('../models/Branch');
const Enquiry = require('../models/Enquiry');
const LandingSettings = require('../models/LandingSettings');
const ActivityLog = require('../models/ActivityLog');
const Transaction = require('../models/Transaction');
const Offer = require('../models/Offer');
const Otp = require('../models/Otp');
const WebhookEvent = require('../models/WebhookEvent');
const { validateAndComputeCoupon } = require('../utils/couponHelper');
const enquiryService = require('../services/enquiryService');
const guestBookingService = require('../services/guestBookingService');
const { isPastDateTimeKolkata, getKolkataCurrentDateStr } = require('../utils/timezoneHelper');
const { 
  getBookedSlotsForDateAndSpecialist, 
  checkSlotConflict, 
  isSpecialistOnLeave, 
  cleanSpecialistName,
  generateSlotKeys,
  getSlotsCoveredByAppointment,
  STANDARD_SALON_TIME_SLOTS 
} = require('../utils/appointmentHelper');

const DEFAULT_GALLERY_ITEMS = [
  { id: '1', title: 'Balayage Blonde Transformation', category: 'Hair', url: '' },
  { id: '2', title: '24K Gold Ritual Treatment', category: 'Facials', url: '' },
  { id: '3', title: 'Royal HD Bridal Glam', category: 'Bridal', url: '' },
  { id: '4', title: 'Jubilee Hills VIP Suite', category: 'Interiors', url: '' },
  { id: '5', title: 'Keratin Gloss Finish', category: 'Hair', url: '' },
  { id: '6', title: 'Aroma Hydro Therapy', category: 'Facials', url: '' }
];

const DEFAULT_FAQ_ITEMS = [
  { id: '1', question: 'How do I book an online appointment at SPY Salon?', answer: 'You can book in under 30 seconds using our online booking wizard on this website. Simply pick your outlet, select your treatment, date, and time slot.' },
  { id: '2', question: 'What safety and hygiene measures are followed?', answer: 'All our tools undergo hospital-grade UV sterilization after every client. We use single-use towels and disposable aprons.' },
  { id: '3', question: 'Can I reschedule or cancel my appointment?', answer: 'Yes, you can reschedule or cancel up to 2 hours prior to your slot duration by calling our hotline or via SMS link.' },
  { id: '4', question: 'Do you offer bridal and group booking packages?', answer: 'Absolutely! We offer customized pre-bridal care, HD makeup, and private spa lounge reservations for group celebrations.' }
];

const DEFAULT_WEBSITE_LINKS = [
  { id: '1', label: 'Popular Services', url: '/services', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '2', label: 'Pricing & Packages', url: '/pricing', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '3', label: 'Offers & Coupons', url: '/offers', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '4', label: 'Lookbook & Gallery', url: '/gallery', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '5', label: 'About Our Stylists', url: '/about', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '6', label: 'Frequently Asked Questions', url: '/faqs', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '7', label: 'VIP Membership', url: '/membership', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '8', label: 'Career Opportunities', url: '/careers', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '9', label: 'Privacy Policy', url: '/privacy', isExternal: false, isActive: true, category: 'Legal' },
  { id: '10', label: 'Terms & Conditions', url: '/terms', isExternal: false, isActive: true, category: 'Legal' }
];

// Get Landing Page Settings
exports.getLandingSettings = async (req, res) => {
  try {
    let settings = await LandingSettings.findOne({ key: 'main_landing_settings' });
    if (!settings) {
      settings = await LandingSettings.create({ 
        key: 'main_landing_settings',
        heroTitle: 'Hairs make perfectly',
        heroSubtitle: 'Style come from the hair style',
        galleryItems: DEFAULT_GALLERY_ITEMS,
        faqItems: DEFAULT_FAQ_ITEMS,
        websiteLinks: DEFAULT_WEBSITE_LINKS
      });
    } else {
      let updated = false;
      if (settings.heroTitle === 'SPY Salon | Luxury Beauty Studio & MedSpa' || settings.heroTitle === 'Unveil Your Radiant Beauty' || settings.heroTitle === 'Hairs make perfect') {
        settings.heroTitle = 'Hairs make perfectly';
        updated = true;
      }
      if (!settings.heroSubtitle) {
        settings.heroSubtitle = 'Style come from the hair style';
        updated = true;
      }
      if (settings.galleryItems === undefined) {
        settings.galleryItems = DEFAULT_GALLERY_ITEMS;
        updated = true;
      } else if (Array.isArray(settings.galleryItems)) {
        for (let i = 0; i < settings.galleryItems.length; i++) {
          if (settings.galleryItems[i].url && settings.galleryItems[i].url.includes('unsplash.com')) {
            settings.galleryItems[i].url = '';
            updated = true;
          }
        }
      }
      if (settings.faqItems === undefined) {
        settings.faqItems = DEFAULT_FAQ_ITEMS;
        updated = true;
      }
      if (settings.websiteLinks === undefined || !Array.isArray(settings.websiteLinks) || settings.websiteLinks.length === 0) {
        settings.websiteLinks = DEFAULT_WEBSITE_LINKS;
        updated = true;
      }
      if (updated) {
        await settings.save();
      }
    }
    return res.status(200).json({ success: true, data: settings });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Helper to convert '11:00 AM' to minutes from midnight
const timeToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const parts = timeStr.trim().split(/\s+/);
  const time = parts[0];
  const modifier = parts[1];
  let [hours, minutes] = time.split(':');
  hours = parseInt(hours, 10);
  minutes = parseInt(minutes, 10) || 0;
  if (modifier === 'PM' && hours < 12) hours += 12;
  if (modifier === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
};

// Convert '09:00' (24h) to minutes
const time24ToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const [hours, minutes] = timeStr.split(':');
  return parseInt(hours, 10) * 60 + (parseInt(minutes, 10) || 0);
};

// Verify if a specialist is available at a given date/time slot
const verifySpecialistAvailability = async (specialist, date, timeSlot, durationMinutes = 30) => {
  if (!specialist) return { available: true };
  if (specialist.status === 'Inactive') return { available: false, reason: 'Specialist account is currently inactive.' };
  
  const specName = specialist.name ? String(specialist.name).trim() : '';

  // 1. Check approved leave overlaying requested date
  const leaveConflict = await isSpecialistOnLeave(date, specialist);
  if (leaveConflict) {
    return { 
      available: false, 
      reason: `This staff member is unavailable on the selected date (${date}) because they are on approved leave (${leaveConflict.startDate} to ${leaveConflict.endDate}). Please select another staff member or another date.` 
    };
  }

  // 2. Check overlapping booked appointment
  const conflict = await checkSlotConflict({
    appointmentDate: date,
    appointmentTime: timeSlot,
    durationMinutes,
    specialistName: specName
  });

  if (conflict.hasConflict) {
    return { available: false, reason: conflict.reason };
  }

  return { available: true };
};

// Get Services (Reflects Admin Updates Live)
exports.getServices = async (req, res) => {
  try {
    const filter = { isActive: { $ne: false } };
    if (req.query.serviceType) {
      filter.serviceType = req.query.serviceType;
    }
    const services = await Service.find(filter).sort({ category: 1, name: 1 });
    return res.status(200).json({
      success: true,
      count: services.length,
      data: services
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Get Single Service by ID, Slug, or Name
exports.getServiceById = async (req, res) => {
  try {
    const { id } = req.params;
    let service = null;

    if (mongoose.Types.ObjectId.isValid(id)) {
      service = await Service.findById(id);
    }

    if (!service) {
      const cleanId = String(id).toLowerCase().trim();
      const slugId = cleanId.replace(/[^a-z0-9]+/g, '-');
      service = await Service.findOne({
        $or: [
          { slug: cleanId },
          { slug: slugId },
          { name: new RegExp(`^${cleanId}$`, 'i') },
          { name: new RegExp(`^${cleanId.replace(/-/g, ' ')}$`, 'i') }
        ]
      });
    }

    if (!service) {
      return res.status(404).json({
        success: false,
        message: `Selected service '${id}' not found`
      });
    }

    return res.status(200).json({
      success: true,
      data: service
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Get Specialists List
exports.getSpecialists = async (req, res) => {
  try {
    const specialists = await Employee.find({ status: 'Active' }).sort({ name: 1 });
    return res.status(200).json({
      success: true,
      count: specialists.length,
      data: specialists
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Get Customer Reviews
exports.getReviews = async (req, res) => {
  try {
    const reviews = await Review.find().sort({ createdAt: -1 });
    return res.status(200).json({
      success: true,
      data: reviews
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Submit Customer Review
exports.submitReview = async (req, res) => {
  try {
    const { customerName, customerEmail, serviceName, rating, comment } = req.body;
    if (!customerName || !rating || !comment) {
      return res.status(400).json({ success: false, message: 'Please provide name, rating, and comment.' });
    }

    const newReview = await Review.create({
      customerName,
      customerEmail,
      serviceName: serviceName || 'General Service',
      rating: Number(rating),
      comment
    });

    // Create ONE idempotent notification for Admin
    try {
      const notificationController = require('./notificationController');
      await notificationController.dispatchNotification(req.app, {
        role: 'admin',
        title: `⭐ New Review Received (${rating} Stars)`,
        message: `${customerName} posted a ${rating}-star review for ${serviceName || 'SPY Salon'}: "${comment.substring(0, 60)}..."`,
        type: 'review',
        priority: 'normal',
        reviewId: newReview._id.toString(),
        link: '/admin?tab=reviews'
      });
    } catch (notifErr) {
      console.error('[PublicController] Review notification error:', notifErr.message);
    }

    return res.status(201).json({ success: true, message: 'Thank you for your review!', data: newReview });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Get Branches
exports.getBranches = async (req, res) => {
  try {
    const branches = await Branch.find({ isActive: true }).sort({ name: 1 });
    return res.status(200).json({ success: true, count: branches.length, data: branches });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Get Offers
exports.getOffers = async (req, res) => {
  try {
    let offers = await Offer.find({ isActive: true }).sort({ createdAt: -1 });
    if (!offers || offers.length === 0) {
      offers = [
        { id: 'o1', title: 'WELCOME LUXURY 20', code: 'SPYFIRST20', discountPercentage: 20, description: 'Get flat 20% off on your first salon service booking.', validUntil: '2026-12-31' },
        { id: 'o2', title: 'GOLD FACIAL SPECIAL', code: 'GOLDFACIAL', discountPercentage: 25, description: 'Save 25% on all 24K Gold & Diamond Skin Care treatments.', validUntil: '2026-12-31' },
        { id: 'o3', title: 'SPA WEEKEND RELAX', code: 'SPAWEEKEND', discountPercentage: 15, description: 'Special 15% discount on Aromatherapy & Deep Tissue Massage packages.', validUntil: '2026-12-31' }
      ];
    }
    return res.status(200).json({ success: true, count: offers.length, data: offers });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Get Booked Time Slots for a Given Date and Specialist
exports.getBookedSlots = async (req, res) => {
  try {
    const { date, specialist } = req.query;
    const targetDate = date || getKolkataCurrentDateStr();
    const bookedTimeSlots = await getBookedSlotsForDateAndSpecialist(targetDate, specialist);

    return res.status(200).json({
      success: true,
      date: targetDate,
      specialist: specialist || 'All',
      bookedSlots: bookedTimeSlots
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Book Appointment Public Endpoint (Syncs with Admin & Employee Desks)
exports.bookAppointment = async (req, res) => {
  try {
    const { 
      customerName, 
      customerPhone, 
      customerEmail, 
      branch, 
      service, 
      staffPreference, 
      specialistName,
      appointmentDate, 
      appointmentTime, 
      paymentMethod,
      paymentDetails,
      notes 
    } = req.body;

    if (!customerName || !customerPhone || !branch || !service || !appointmentDate || !appointmentTime) {
      return res.status(400).json({ success: false, message: 'Please provide all required booking fields.' });
    }

    const normalizedPhone = String(customerPhone).trim();
    const phoneDigits = normalizedPhone.replace(/\D/g, '').slice(-10);

    // Unauthenticated guest bookings must verify phone OTP before confirming
    if (!req.user) {
      const providedOtp = req.body.phoneOtp || req.body.otp;
      if (!providedOtp) {
        return res.status(401).json({
          success: false,
          message: 'Phone OTP verification is required for guest bookings.'
        });
      }
      const otpQueryIdentifiers = [normalizedPhone];
      if (phoneDigits.length >= 7) otpQueryIdentifiers.push(phoneDigits);
      const otpRecord = await Otp.findOne({
        identifier: { $in: otpQueryIdentifiers },
        purpose: { $in: ['verification', 'login'] }
      });
      if (!otpRecord || new Date() > otpRecord.expiresAt) {
        if (otpRecord) await Otp.deleteOne({ _id: otpRecord._id });
        return res.status(401).json({ success: false, message: 'Invalid or expired phone OTP.' });
      }
      if (otpRecord.attempts >= 5) {
        await Otp.deleteOne({ _id: otpRecord._id });
        return res.status(429).json({ success: false, message: 'Too many invalid OTP attempts. Please request a new code.' });
      }
      const hashedInput = crypto.createHash('sha256').update(String(providedOtp).trim()).digest('hex');
      const aBuf = Buffer.from(otpRecord.hashedOtp, 'utf8');
      const bBuf = Buffer.from(hashedInput, 'utf8');
      if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
        otpRecord.attempts += 1;
        await otpRecord.save();
        return res.status(401).json({ success: false, message: 'Invalid or expired phone OTP.' });
      }
      await Otp.deleteOne({ _id: otpRecord._id });
    }

    // Cap pending unpaid bookings per phone number (max 2)
    const pendingUnpaidCount = await Appointment.countDocuments({
      customerPhone: normalizedPhone,
      status: 'Pending',
      paymentStatus: { $in: ['Unpaid', 'Pending'] }
    });
    if (pendingUnpaidCount >= 2) {
      return res.status(429).json({
        success: false,
        message: 'Too many pending unpaid bookings for this phone number. Please complete or cancel an existing booking.'
      });
    }

    // MANDATORY BACKEND PAST-SLOT VALIDATION (Asia/Kolkata timezone)
    if (isPastDateTimeKolkata(appointmentDate, appointmentTime)) {
      return res.status(400).json({ 
        success: false, 
        message: 'Please select a future appointment time.' 
      });
    }

    // Service Validation & Price Resolution (strip package tier suffix e.g. "body spa (Classic Standard)" -> "body spa")
    const rawServiceName = String(service || '').trim();
    const cleanServiceName = rawServiceName.replace(/\s*\([^)]*\)/g, '').trim();

    let serviceDoc = await Service.findOne({
      $or: [
        { name: new RegExp(`^${rawServiceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        { name: new RegExp(`^${cleanServiceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        { name: new RegExp(cleanServiceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
        ...(req.body.serviceId && mongoose.Types.ObjectId.isValid(req.body.serviceId) ? [{ _id: req.body.serviceId }] : []),
        ...(mongoose.Types.ObjectId.isValid(rawServiceName) ? [{ _id: rawServiceName }] : [])
      ]
    });

    if (!serviceDoc) {
      return res.status(400).json({ success: false, message: `Requested service "${service}" is currently unavailable or not found.` });
    }

    // Always compute price from DB; never trust client-supplied price/total/discount
    const validatedPrice = Number(serviceDoc.discountPrice || serviceDoc.price || 0);

    const inputSpecialistName = specialistName || staffPreference || 'Any Available Specialist';
    let chosenSpecialist = null;
    let specialistDoc = null;

    if (inputSpecialistName === 'Any Available Specialist') {
      // 1. Find all active specialists across Employee and User collections
      const specialists = await Employee.find({ status: { $ne: 'Inactive' } });
      const userSpecialists = await User.find({ role: 'employee', status: { $ne: 'Inactive' } });
      const allSpecs = [...specialists, ...userSpecialists];

      // 2. Loop through and check availability
      for (const spec of allSpecs) {
        const check = await verifySpecialistAvailability(spec, appointmentDate, appointmentTime);
        if (check.available) {
          chosenSpecialist = `${spec.name} (Specialist)`;
          specialistDoc = spec;
          break;
        }
      }

      if (!chosenSpecialist) {
        return res.status(409).json({
          success: false,
          message: `No specialist is available for ${appointmentDate} at ${appointmentTime}. Please select another time slot.`
        });
      }
    } else {
      const cleanName = inputSpecialistName.split('(')[0].trim();
      const firstWord = cleanName.split(/\s+/)[0];
      const escapedClean = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const escapedFirst = firstWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      specialistDoc = await Employee.findOne({
        $or: [
          { name: new RegExp(`^${escapedClean}$`, 'i') },
          { name: new RegExp(escapedFirst, 'i') }
        ]
      }) || await User.findOne({
        $or: [
          { name: new RegExp(`^${escapedClean}$`, 'i') },
          { name: new RegExp(escapedFirst, 'i') }
        ],
        role: { $in: ['employee', 'admin', 'receptionist'] }
      });

      if (specialistDoc) {
        const check = await verifySpecialistAvailability(specialistDoc, appointmentDate, appointmentTime);
        if (!check.available) {
          return res.status(409).json({
            success: false,
            message: check.reason
          });
        }
      } else {
        return res.status(400).json({
          success: false,
          message: `Specialist "${inputSpecialistName}" could not be found.`
        });
      }
      chosenSpecialist = inputSpecialistName;
    }

    // Branch ID mapping & validation
    const rawBranch = String(branch || 'Jubilee Hills').trim();
    const branchKey = rawBranch.toLowerCase().includes('jubilee') ? 'Jubilee' :
                      rawBranch.toLowerCase().includes('banjara') ? 'Banjara' :
                      rawBranch.toLowerCase().includes('gachibowli') ? 'Gachibowli' : rawBranch;

    let branchDoc = await Branch.findOne({
      $or: [
        { name: new RegExp(branchKey, 'i') },
        { code: new RegExp(branchKey, 'i') },
        { name: new RegExp(rawBranch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
        ...(mongoose.Types.ObjectId.isValid(rawBranch) ? [{ _id: rawBranch }] : [])
      ]
    });

    if (!branchDoc) {
      branchDoc = await Branch.findOne({ isActive: true });
    }

    if (!branchDoc) {
      return res.status(400).json({ success: false, message: `Requested branch "${branch}" is invalid or inactive.` });
    }
    const branchId = branchDoc._id.toString();

    const bookingId = 'SPY-' + Math.floor(100000 + Math.random() * 900000);
    const chosenPayment = paymentMethod || 'Cash';
    
    // Server-Authoritative Cryptographic Payment & Amount Verification Logic
    let initialPaymentStatus = 'Pending';
    if (chosenPayment === 'Razorpay' && paymentDetails?.razorpay_order_id && paymentDetails?.razorpay_payment_id && paymentDetails?.razorpay_signature) {
      const razorpaySecret = process.env.RAZORPAY_KEY_SECRET;
      const clientProvidedAmount = paymentDetails?.amount !== undefined ? Number(paymentDetails.amount) : null;
      const isAmountValid = clientProvidedAmount === null || clientProvidedAmount === validatedPrice;
      
      if (razorpaySecret && isAmountValid) {
        const hmac = crypto.createHmac('sha256', razorpaySecret);
        hmac.update(`${paymentDetails.razorpay_order_id}|${paymentDetails.razorpay_payment_id}`);
        const generatedSignature = hmac.digest('hex');
        const sigBuf = Buffer.from(String(paymentDetails.razorpay_signature || ''), 'utf8');
        const genBuf = Buffer.from(generatedSignature, 'utf8');
        if (sigBuf.length === genBuf.length && crypto.timingSafeEqual(sigBuf, genBuf)) {
          initialPaymentStatus = 'Paid';
        }
      }
    } else if (chosenPayment === 'UPI') {
      // UPI payments require explicit verification by salon cashier/receptionist
      initialPaymentStatus = 'Pending';
    }
    
    const { getKolkataCurrentDateStr, getKolkataCurrentTimeStr } = require('../utils/timezoneHelper');
    const now = new Date();
    const bookingDateTime = now;
    const bookingDateStr = getKolkataCurrentDateStr();
    const bookingTimeFormattedStr = getKolkataCurrentTimeStr();

    // Link customer ID if registered user matches
    const cleanCustEmail = customerEmail ? String(customerEmail).toLowerCase().trim() : null;
    const cleanCustPhone = customerPhone ? String(customerPhone).trim() : null;
    const reqCustId = req.body.customerId ? String(req.body.customerId) : null;

    let customer = null;
    if (reqCustId && mongoose.Types.ObjectId.isValid(reqCustId)) {
      customer = await User.findById(reqCustId);
    }
    if (!customer) {
      customer = await User.findOne({
        $or: [
          ...(cleanCustEmail ? [{ email: new RegExp(`^${cleanCustEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }] : []),
          ...(cleanCustPhone ? [{ phone: cleanCustPhone }] : [])
        ]
      });
    }

    const reqPkg = req.body.packageTier || req.body.packageName || null;
    const packageTierVal = (reqPkg && reqPkg !== 'No Package' && reqPkg !== 'null' && reqPkg !== 'undefined') ? reqPkg : null;

    // Multi-service array & additionalServices processing with MongoDB authoritative price validation
    let servicesToSave = [];
    let additionalServicesToSave = [];
    let totalDurationMins = 30;
    let finalServiceName = '';
    let serverCalculatedPrice = 0;

    if (Array.isArray(req.body.services) && req.body.services.length > 0) {
      for (const s of req.body.services) {
        const sId = s.serviceId || s._id || s.id;
        let dbSrv = null;
        if (sId && mongoose.Types.ObjectId.isValid(sId)) {
          dbSrv = await Service.findOne({ _id: sId, isActive: { $ne: false } });
        }
        if (!dbSrv && s.name) {
          dbSrv = await Service.findOne({ name: new RegExp(`^${String(s.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), isActive: { $ne: false } });
        }

        if (!dbSrv) {
          return res.status(400).json({ success: false, message: `Requested service "${s.name || sId}" is currently unavailable or not found.` });
        }

        const dbPrice = Number(dbSrv.discountPrice || dbSrv.price || 0);
        const dbDuration = Number(dbSrv.durationMinutes || 30);

        servicesToSave.push({
          serviceId: dbSrv._id.toString(),
          name: dbSrv.name,
          price: dbPrice,
          durationMinutes: dbDuration
        });
        serverCalculatedPrice += dbPrice;
      }
      totalDurationMins = servicesToSave.reduce((sum, s) => sum + (s.durationMinutes || 30), 0);
      const namesList = servicesToSave.map(s => s.name).join(', ');
      finalServiceName = packageTierVal ? `${namesList} (${packageTierVal})` : namesList;
    } else {
      servicesToSave = [{
        serviceId: serviceDoc ? serviceDoc._id.toString() : null,
        name: serviceDoc ? serviceDoc.name : rawServiceName,
        price: validatedPrice,
        durationMinutes: serviceDoc ? (serviceDoc.durationMinutes || 30) : 30
      }];
      serverCalculatedPrice = validatedPrice;
      totalDurationMins = serviceDoc ? (serviceDoc.durationMinutes || 30) : 30;
      finalServiceName = packageTierVal ? `${serviceDoc.name} (${packageTierVal})` : serviceDoc.name;
    }

    // Process explicit additionalServices array if provided, or slice from servicesToSave
    if (Array.isArray(req.body.additionalServices) && req.body.additionalServices.length > 0) {
      for (const addS of req.body.additionalServices) {
        const sId = addS.serviceId || addS._id || addS.id;
        let dbSrv = null;
        if (sId && mongoose.Types.ObjectId.isValid(sId)) {
          dbSrv = await Service.findOne({ _id: sId, isActive: { $ne: false } });
        }
        if (!dbSrv && addS.name) {
          dbSrv = await Service.findOne({ name: new RegExp(`^${String(addS.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), isActive: { $ne: false } });
        }
        if (!dbSrv) {
          return res.status(400).json({ success: false, message: `Requested additional service "${addS.name || sId}" is currently unavailable or not found.` });
        }
        additionalServicesToSave.push({
          serviceId: dbSrv._id.toString(),
          name: dbSrv.name,
          price: Number(dbSrv.discountPrice || dbSrv.price || 0),
          durationMinutes: Number(dbSrv.durationMinutes || 30)
        });
      }
      totalDurationMins += additionalServicesToSave.reduce((sum, s) => sum + (s.durationMinutes || 30), 0);
    } else if (servicesToSave.length > 1) {
      additionalServicesToSave = servicesToSave.slice(1);
    }

    // Final duration-aware availability / double-booking check immediately before appointment creation
    if (chosenSpecialist && chosenSpecialist !== 'Any Available Specialist') {
      const conflict = await checkSlotConflict({
        appointmentDate,
        appointmentTime,
        durationMinutes: totalDurationMins,
        specialistName: chosenSpecialist
      });
      if (conflict.hasConflict) {
        return res.status(409).json({
          success: false,
          message: conflict.reason || 'Sorry, this slot is no longer available. Please select another time.'
        });
      }
    }

    const additionalTotal = additionalServicesToSave.reduce((sum, s) => sum + Number(s.price || 0), 0);
    const baseBookingTotal = serverCalculatedPrice + (Array.isArray(req.body.additionalServices) && req.body.additionalServices.length > 0 ? additionalTotal : 0);

    // Server-side coupon validation (expiry, global usageLimit, perUserLimit)
    let appliedOffer = null;
    let discountAmount = 0;
    let finalBillingAmount = baseBookingTotal;
    if (req.body.couponCode) {
      const couponResult = await validateAndComputeCoupon({
        couponCode: req.body.couponCode,
        baseAmount: baseBookingTotal,
        serviceName: finalServiceName,
        userId: req.user?._id || customer?._id || null,
        customerPhone: normalizedPhone,
        customerEmail: cleanCustEmail,
        scope: 'booking'
      });
      appliedOffer = couponResult.offer;
      discountAmount = couponResult.discountAmount;
      finalBillingAmount = couponResult.finalAmount;
    }

    // Prevent Razorpay paymentId replay across bookings
    let inlineGatewayPaymentId = null;
    let inlineGatewayOrderId = null;
    if (chosenPayment === 'Razorpay' && paymentDetails?.razorpay_payment_id) {
      const existingByPay = await Appointment.findOne({ gatewayPaymentId: paymentDetails.razorpay_payment_id });
      if (existingByPay) {
        return res.status(409).json({ success: false, message: 'Payment ID has already been used for another booking.' });
      }
      if (initialPaymentStatus === 'Paid') {
        inlineGatewayPaymentId = paymentDetails.razorpay_payment_id;
        inlineGatewayOrderId = paymentDetails.razorpay_order_id || null;
      }
    }

    const computedSlotKeys = generateSlotKeys(chosenSpecialist, appointmentDate, appointmentTime, totalDurationMins);

    const newAppointment = await Appointment.create({
      bookingId,
      customerName,
      customerPhone,
      customerEmail: customerEmail || '',
      branch,
      branchId,
      service: finalServiceName,
      services: servicesToSave,
      additionalServices: additionalServicesToSave,
      totalDuration: totalDurationMins,
      packageTier: packageTierVal,
      packageName: packageTierVal,
      price: finalBillingAmount,
      discountAmount,
      couponCode: appliedOffer ? appliedOffer.code : null,
      finalAmount: finalBillingAmount,
      gatewayOrderId: inlineGatewayOrderId,
      ...(inlineGatewayPaymentId ? { gatewayPaymentId: inlineGatewayPaymentId } : {}),
      specialistName: chosenSpecialist,
      slotKeys: computedSlotKeys,
      bookingDateTime,
      bookingDate: bookingDateStr,
      bookingTimeFormatted: bookingTimeFormattedStr,
      appointmentDate,
      appointmentTime,
      paymentMethod: chosenPayment,
      paymentStatus: initialPaymentStatus,
      paymentDetails: paymentDetails || {},
      notes: notes || '',
      status: 'Pending',
      customerId: customer ? customer._id.toString() : null
    });

    if (appliedOffer) {
      await Offer.updateOne({ _id: appliedOffer._id }, { $inc: { usedCount: 1 } });
    }

    // Dispatch Targeted Notification to Assigned Employee or Broadcast to All Employees
    try {
      const notificationController = require('./notificationController');
      const notifMsg = `${customerName} has booked a ${service} appointment.\n\nDate: ${appointmentDate}\nTime: ${appointmentTime}\nBranch: ${branch}\nBooking ID: ${bookingId}`;

      let targetUserId = null;
      let targetEmail = null;

      if (specialistDoc) {
        targetEmail = specialistDoc.email ? specialistDoc.email.toLowerCase().trim() : null;
        const userAccount = await User.findOne({
          $or: [
            { _id: specialistDoc._id },
            ...(targetEmail ? [{ email: targetEmail }] : [])
          ]
        });
        if (userAccount) {
          targetUserId = userAccount._id.toString();
        } else {
          targetUserId = specialistDoc._id.toString();
        }
      }

      await notificationController.dispatchNotification(req.app, {
        userId: targetUserId,
        email: targetEmail,
        role: 'employee',
        title: 'New Appointment Booked 📅',
        message: notifMsg,
        type: 'appointment',
        priority: 'high',
        bookingId: bookingId,
        appointmentId: newAppointment._id.toString(),
        link: '/employee?tab=queue'
      });
    } catch (notifErr) {
      console.error('[PublicController] Employee notification dispatch error:', notifErr);
    }

    // Dispatch Notification to Admin Desk
    try {
      const notificationController = require('./notificationController');
      await notificationController.dispatchNotification(req.app, {
        role: 'admin',
        title: 'New Salon Appointment 📅',
        message: `${customerName} booked ${service} with ${chosenSpecialist} for ${appointmentDate} ${appointmentTime} (#${bookingId}).`,
        type: 'appointment',
        bookingId: bookingId,
        appointmentId: newAppointment._id.toString(),
      });
    } catch (adminNotifErr) {
      console.error('[PublicController] Admin notification error:', adminNotifErr);
    }
    try {
      const notificationController = require('./notificationController');
      const custUserId = customer ? customer._id.toString() : null;
      const custEmail = customerEmail ? customerEmail.toLowerCase().trim() : null;

      // 1. Confirmed Notification for Customer
      await notificationController.dispatchNotification(req.app, {
        userId: custUserId,
        email: custEmail,
        role: 'user',
        title: 'Appointment Confirmed! 🎉',
        message: `Dear ${customerName}, your appointment for ${service} (#${bookingId}) with ${chosenSpecialist} on ${appointmentDate} at ${appointmentTime} has been successfully booked.`,
        type: 'appointment',
        priority: 'high',
        bookingId: bookingId,
        appointmentId: newAppointment._id.toString(),
        link: '/appointments'
      });

      // 2. Time Alert Notification for Customer
      await notificationController.dispatchNotification(req.app, {
        userId: custUserId,
        email: custEmail,
        role: 'user',
        title: 'Upcoming Appointment Alert ⏰',
        message: `Time Alert: Your ${service} appointment is scheduled for ${appointmentDate} at ${appointmentTime} at ${branch || 'SPY Salon Jubilee Hills'}.`,
        type: 'appointment',
        priority: 'normal',
        bookingId: bookingId,
        appointmentId: newAppointment._id.toString(),
        link: '/appointments'
      });
    } catch (custNotifErr) {
      console.error('[PublicController] Customer notification error:', custNotifErr);
    }

    // Emit live socket event to all staff & admin dashboards
    const io = req.app ? req.app.get('io') : null;
    if (io) {
      io.to('room:employee').emit('appointment:updated', { appointment: newAppointment });
      io.to('room:admin').emit('appointment:updated', { appointment: newAppointment });
    }

    // Create entry in ActivityLog
    await ActivityLog.create({
      action: 'New Appointment Booked',
      details: `Client ${customerName} booked appointment #${bookingId} for ${service}.`,
      user: customerName,
      branchId
    });

    // Create entry in Transaction with Idempotency check if paid
    if (initialPaymentStatus === 'Paid') {
      const existingTxn = await Transaction.findOne({
        $or: [
          { description: { $regex: bookingId } },
          { appointmentId: newAppointment._id.toString() }
        ]
      });

      if (!existingTxn) {
        await Transaction.create({
          txnId: `TXN-${Math.floor(100000 + Math.random() * 900000)}`,
          appointmentId: newAppointment._id.toString(),
          type: 'Credited',
          category: 'Appointment Booking',
          description: `Appointment Payment #${bookingId} (${customerName})`,
          amount: validatedPrice,
          paymentMethod: chosenPayment,
          status: 'Completed',
          branchId
        });
      }
    }

    // Async Guest Booking processing in background (auto-creation of accounts)
    setImmediate(async () => {
      try {
        await guestBookingService.processGuestBooking({
          appointment: newAppointment,
          customerName,
          customerEmail,
          customerPhone,
          service,
          branch,
          specialistName: chosenSpecialist,
          appointmentDate,
          appointmentTime,
          paymentMethod: chosenPayment,
          paymentStatus: initialPaymentStatus,
          price: 0
        });
      } catch (gErr) {
        console.error('[PublicController] Guest booking async error:', gErr);
      }
    });

    return res.status(201).json({
      success: true,
      message: 'Appointment booked successfully!',
      data: newAppointment
    });
  } catch (error) {
    if (error.code === 11000 || (error.message && (error.message.includes('slotKeys') || error.message.includes('E11000')))) {
      return res.status(409).json({
        success: false,
        message: 'Sorry, this time slot has just been booked by another customer. Please select another time.'
      });
    }
    return res.status(500).json({ success: false, message: 'Failed to complete appointment booking.', error: error.message });
  }
};

// Contact Us submit endpoint
exports.submitContact = async (req, res) => {
  try {
    const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '';
    
    // Delegate to Enquiry Service
    const enquiryRecord = await enquiryService.createEnquiry(req.body, req.app, clientIp);
    const defaultAdminMsg = `Hello SPY Salon Concierge,\n\nI have submitted an enquiry.\n\n🆔 Enquiry ID: ${enquiryRecord.enquiryId}\n👤 Name: ${enquiryRecord.name}\n📞 Phone: ${enquiryRecord.phone || 'Not Provided'}\n📧 Email: ${enquiryRecord.email}`;

    const adminWhatsAppNumber = process.env.ADMIN_WHATSAPP_NUMBER || '919490644434';
    const cleanAdminNum = adminWhatsAppNumber.split(',')[0].replace(/[^0-9]/g, '') || '919490644434';
    const whatsappAdminLink = `https://wa.me/${cleanAdminNum}?text=${encodeURIComponent(defaultAdminMsg)}`;

    const cleanCustomerNum = enquiryRecord.phone ? enquiryRecord.phone.replace(/[^0-9]/g, '') : '';
    const customerWaUrl = cleanCustomerNum ? `https://wa.me/${cleanCustomerNum}` : '';

    return res.status(201).json({
      success: true,
      message: 'Thank you for reaching out! Your enquiry has been received and our concierge team will respond shortly.',
      data: {
        enquiryId: enquiryRecord.enquiryId,
        name: enquiryRecord.name,
        email: enquiryRecord.email,
        phone: enquiryRecord.phone,
        status: enquiryRecord.status,
        createdAt: enquiryRecord.createdAt,
        whatsappAdminLink,
        whatsappCustomerChatUrl: customerWaUrl
      }
    });

  } catch (error) {
    if (error.statusCode === 400) {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('[PublicController] Error submitting enquiry:', error);
    return res.status(500).json({ 
      success: false, 
      message: 'Failed to process inquiry submission.',
      error: error.message 
    });
  }
};

/**
 * POST /api/v1/appointments/create-order
 * Creates a Pending booking + server-computed Razorpay orderId (never trusts client price).
 */
exports.createBookingOrder = async (req, res, next) => {
  try {
    const {
      customerName,
      customerPhone,
      customerEmail,
      branch,
      service,
      appointmentDate,
      appointmentTime,
      couponCode
    } = req.body;

    if (!customerName || !customerPhone || !service || !appointmentDate || !appointmentTime) {
      return res.status(400).json({ success: false, message: 'Missing required booking fields.' });
    }

    const normalizedPhone = String(customerPhone).trim();
    const pendingUnpaidCount = await Appointment.countDocuments({
      customerPhone: normalizedPhone,
      status: 'Pending',
      paymentStatus: { $in: ['Unpaid', 'Pending'] }
    });
    if (pendingUnpaidCount >= 2) {
      return res.status(429).json({
        success: false,
        message: 'Too many pending unpaid bookings for this phone number.'
      });
    }

    const rawServiceName = String(service || '').trim();
    const cleanServiceName = rawServiceName.replace(/\s*\([^)]*\)/g, '').trim();
    const serviceDoc = await Service.findOne({
      $or: [
        { name: new RegExp(`^${rawServiceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        { name: new RegExp(`^${cleanServiceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        ...(mongoose.Types.ObjectId.isValid(rawServiceName) ? [{ _id: rawServiceName }] : [])
      ]
    });
    if (!serviceDoc) {
      return res.status(400).json({ success: false, message: `Requested service "${service}" not found.` });
    }

    const baseAmount = Number(serviceDoc.discountPrice || serviceDoc.price || 0);
    const { offer, discountAmount, finalAmount } = await validateAndComputeCoupon({
      couponCode,
      baseAmount,
      serviceName: serviceDoc.name,
      userId: req.user?._id || null,
      customerPhone: normalizedPhone,
      customerEmail: customerEmail ? String(customerEmail).trim().toLowerCase() : null,
      scope: 'booking'
    });

    const bookingId = 'SPY-' + crypto.randomInt(100000, 1000000);
    const orderId = 'ORD-APT-' + crypto.randomBytes(10).toString('hex');

    const appointment = await Appointment.create({
      bookingId,
      customerName: String(customerName).trim(),
      customerPhone: normalizedPhone,
      customerEmail: customerEmail ? String(customerEmail).trim().toLowerCase() : '',
      branch: branch || 'Jubilee Hills',
      service: serviceDoc.name,
      services: [{
        serviceId: serviceDoc._id.toString(),
        name: serviceDoc.name,
        price: baseAmount,
        durationMinutes: serviceDoc.durationMinutes || 30
      }],
      totalDuration: serviceDoc.durationMinutes || 30,
      price: finalAmount,
      discountAmount,
      couponCode: offer ? offer.code : null,
      finalAmount,
      appointmentDate,
      appointmentTime,
      paymentMethod: 'Razorpay',
      paymentStatus: 'Pending',
      status: 'Pending',
      gatewayOrderId: orderId,
      customerId: req.user?._id ? req.user._id.toString() : null
    });

    return res.status(201).json({
      success: true,
      data: {
        bookingId: appointment.bookingId,
        orderId,
        amount: finalAmount,
        discountAmount,
        couponCode: appointment.couponCode,
        currency: 'INR',
        keyId: process.env.RAZORPAY_KEY_ID || null
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/appointments/verify-payment
 * Verifies Razorpay signature (timingSafeEqual), orderId, owner/phone, server amount, and idempotent paymentId (replay = 409).
 */
exports.verifyBookingPayment = async (req, res, next) => {
  try {
    const { bookingId, orderId, paymentId, signature, customerPhone, amount } = req.body;
    if (!bookingId || !orderId || !paymentId || !signature) {
      return res.status(400).json({ success: false, message: 'bookingId, orderId, paymentId, and signature are required.' });
    }

    const secret = process.env.RAZORPAY_KEY_SECRET || process.env.PAYMENT_WEBHOOK_SECRET || '';
    if (!secret) {
      return res.status(503).json({ success: false, message: 'Payment gateway verification is not configured.' });
    }

    const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
    const expBuf = Buffer.from(expected, 'utf8');
    const sigBuf = Buffer.from(String(signature), 'utf8');
    if (expBuf.length !== sigBuf.length || !crypto.timingSafeEqual(expBuf, sigBuf)) {
      return res.status(400).json({ success: false, message: 'Invalid payment signature.' });
    }

    // Replay protection: if paymentId already exists on a different booking -> 409
    const existingByPayment = await Appointment.findOne({ gatewayPaymentId: paymentId });
    if (existingByPayment) {
      if (existingByPayment.bookingId !== bookingId || existingByPayment.gatewayOrderId !== orderId) {
        return res.status(409).json({ success: false, message: 'Payment ID has already been used for another booking.' });
      }
      return res.status(200).json({ success: true, idempotent: true, data: existingByPayment });
    }

    const appointment = await Appointment.findOne({ bookingId, gatewayOrderId: orderId });
    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Booking order not found.' });
    }

    // Owner/phone verification
    if (req.user && appointment.customerId && appointment.customerId !== req.user._id.toString()) {
      return res.status(404).json({ success: false, message: 'Booking order not found.' });
    }
    if (customerPhone) {
      const reqDigits = String(customerPhone).replace(/\D/g, '').slice(-10);
      const appDigits = String(appointment.customerPhone || '').replace(/\D/g, '').slice(-10);
      if (reqDigits && appDigits && reqDigits !== appDigits) {
        return res.status(403).json({ success: false, message: 'Phone number does not match booking owner.' });
      }
    }

    // Server amount verification
    if (amount !== undefined && Number(amount) !== Number(appointment.finalAmount)) {
      return res.status(400).json({ success: false, message: 'Payment amount does not match booking total.' });
    }

    appointment.paymentStatus = 'Paid';
    appointment.gatewayPaymentId = paymentId;
    appointment.paymentDetails = {
      ...(appointment.paymentDetails || {}),
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId
    };
    await appointment.save();

    if (appointment.couponCode) {
      await Offer.updateOne({ code: appointment.couponCode }, { $inc: { usedCount: 1 } });
    }

    return res.status(200).json({ success: true, data: appointment });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/appointments/webhook
 * Raw-body HMAC verified webhook with event deduplication.
 */
exports.handleBookingWebhook = async (req, res, next) => {
  try {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET || '';
    if (!secret) {
      return res.status(503).json({ success: false, message: 'Webhook secret not configured.' });
    }
    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({ success: false, message: 'Webhook requires raw byte body.' });
    }

    const signature = req.headers['x-razorpay-signature'] || req.headers['x-payment-signature'] || '';
    const expected = crypto.createHmac('sha256', secret).update(req.body).digest('hex');
    const expBuf = Buffer.from(expected, 'utf8');
    const sigBuf = Buffer.from(String(signature), 'utf8');
    if (expBuf.length !== sigBuf.length || !crypto.timingSafeEqual(expBuf, sigBuf)) {
      return res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
    }

    const payload = JSON.parse(req.body.toString('utf8'));
    const paymentEntity = payload?.payload?.payment?.entity || payload || {};
    const orderId = paymentEntity.order_id || payload?.orderId;
    const paymentId = paymentEntity.id || payload?.paymentId;
    const status = String(paymentEntity.status || payload?.status || '').toLowerCase();

    if (!orderId || !paymentId) {
      return res.status(400).json({ success: false, message: 'Missing orderId or paymentId.' });
    }

    const eventId = req.headers['x-razorpay-event-id'] || req.headers['x-webhook-event-id'] || `${orderId}:${paymentId}:${status}`;
    try {
      await WebhookEvent.create({ eventKey: `booking:${eventId}` });
    } catch (dupErr) {
      if (dupErr && dupErr.code === 11000) {
        return res.status(200).json({ success: true, idempotent: true, deduplicated: true });
      }
      throw dupErr;
    }

    if (status && !['captured', 'paid', 'succeeded'].includes(status)) {
      return res.status(200).json({ success: true, ignored: true });
    }

    const appointment = await Appointment.findOneAndUpdate(
      { gatewayOrderId: orderId, paymentStatus: { $ne: 'Paid' } },
      { $set: { paymentStatus: 'Paid', gatewayPaymentId: paymentId } },
      { new: true }
    );

    return res.status(200).json({ success: true, data: appointment || null });
  } catch (error) {
    next(error);
  }
};
