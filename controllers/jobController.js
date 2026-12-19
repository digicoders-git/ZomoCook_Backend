const Job = require('../models/Job');
const Candidate = require('../models/Candidate');
const WebSetting = require('../models/WebSetting');
const { hasPermission } = require('../middleware/permissionHelper');

const normalizeCategory = (cat) => {
    if (!cat) return '';
    const clean = cat.trim().toLowerCase();
    if (clean === 'commercial') return 'hotel';
    if (clean === 'domestic') return 'home';
    return clean;
};

const getRemaining75Percent = (job) => {
    if (!job) return null;
    const pricing = job.pricing;
    if (pricing && (pricing.duePay > 0 || pricing.dueAmount > 0)) {
        return Math.round(pricing.duePay || pricing.dueAmount);
    }
    const total = (pricing && (pricing.total || pricing.totalAmount)) || job.totalAmount;
    const advance = (pricing && (pricing.advance || pricing.advanceAmount || pricing.advancePayable)) || job.advanceAmount;
    if (total > 0 && advance > 0) {
        return Math.round(total - advance);
    }
    if (total > 0) {
        return Math.round(total * 0.75);
    }
    if (advance > 0) {
        return Math.round(advance * 3);
    }
    return null;
};

const formatJobNotification = (job) => {
    const cityText = job.city ? `in ${job.city}` : '';
    const isDaily = (job.jobCategory === 'daily' || job.bookingType === 'daily' || (job.title && job.title.toLowerCase().includes('daily')));
    const isEvent = (job.jobCategory === 'party' || job.bookingType === 'party' || (job.title && job.title.toLowerCase().includes('party')));

    let title = 'New Chef Job Alert!';
    let message = '';

    if (isDaily) {
        title = 'New Daily Job Alert!';
        const remaining75 = getRemaining75Percent(job);
        const payoutText = remaining75 && remaining75 > 0 ? `₹${remaining75}` : (job.salaryRange || job.salary || '');

        if (job.staffRequirements && job.staffRequirements.length > 0) {
            const rolesWithRates = job.staffRequirements.map(s => {
                const r = s.role || 'Staff';
                const rawRate = Number(s.ratePerDay || s.rate || 0);
                const rate = rawRate > 0 ? Math.round(rawRate * 0.75) : (s.ratePerDay || s.rate || '');
                return rate ? `${r} (₹${rate}/Day)` : r;
            });
            const summary = rolesWithRates.slice(0, 2).join(', ') + (rolesWithRates.length > 2 ? ` & ${rolesWithRates.length - 2} more` : '');
            const totalText = payoutText ? ` (Payout: ${payoutText})` : '';
            message = `Daily Basis ${cityText}: ${summary}${totalText}. Tap to view & apply!`;
        } else {
            const sal = payoutText || 'Best in Industry';
            message = `Daily Basis Cook ${cityText} • Charges: ${sal}. Tap to view & apply!`;
        }
    } else if (String(job.jobCategory || '').toLowerCase() === 'home' || String(job.hiringPurpose || '').toLowerCase().includes('domestic')) {
        title = 'New Home Cook Job!';
        const firstStaff = Array.isArray(job.commercialStaffList) && job.commercialStaffList[0];
        const role = firstStaff?.role || job.cookPreference || job.jobPosition || 'Domestic Cook';
        const sal = firstStaff?.salaryRange || firstStaff?.salary || job.salaryRange || job.salary || 'Best in Industry';
        message = `Home Cook ${cityText}: ${role} (${sal}). Apply now!`;
    } else if (job.commercialStaffList && job.commercialStaffList.length > 0) {
        title = 'New Restaurant / Hotel Job!';
        const rolesWithSal = job.commercialStaffList.map(s => {
            const r = s.role || 'Chef';
            const sal = s.salaryRange || s.salary || job.salaryRange || '';
            return sal ? `${r} (${sal})` : r;
        });
        const summary = rolesWithSal.slice(0, 2).join(', ') + (rolesWithSal.length > 2 ? ` & ${rolesWithSal.length - 2} more` : '');
        message = `Hotel/Restaurant ${cityText}: ${summary}. Apply now!`;
    } else if (isEvent) {
        title = 'New Party Event Job!';
        const remaining75 = getRemaining75Percent(job);
        let sal = '';
        if (remaining75 && remaining75 > 0) {
            sal = `₹${remaining75}`;
        } else if (job.salary) {
            sal = typeof job.salary === 'string' && job.salary.startsWith('₹') ? job.salary : `₹${job.salary}`;
        } else if (job.salaryRange) {
            sal = typeof job.salaryRange === 'string' && job.salaryRange.startsWith('₹') ? job.salaryRange : `₹${job.salaryRange}`;
        } else {
            sal = '₹1,875';
        }
        message = `Party Chef ${cityText} • Charges: ${sal}. Tap to view & apply!`;
    } else {
        const role = job.jobPosition || job.title || 'Chef / Home Cook';
        const sal = job.salaryRange || job.salary || 'Best in Industry';
        message = `${role} ${cityText} • Salary: ${sal}. Apply now!`;
    }

    return { title, message };
};

/**
 * @desc    Create new job
 * @route   POST /api/jobs
 * @access  Private (Admin)
 */
const createJob = async (req, res) => {
    try {
        // Generate robust unique Job Code
        let nextNumber = 1;
        const highestJob = await Job.findOne({ jobCode: { $regex: /^ZOMO\d+$/ } }).sort({ createdAt: -1 });
        if (highestJob && highestJob.jobCode) {
            const num = parseInt(highestJob.jobCode.replace('ZOMO', ''), 10);
            if (!isNaN(num)) nextNumber = num + 1;
        } else {
            const count = await Job.countDocuments();
            nextNumber = count + 1;
        }
        let jobCode = `ZOMO${nextNumber}`;
        while (await Job.exists({ jobCode })) {
            nextNumber++;
            jobCode = `ZOMO${nextNumber}`;
        }

        let requiresPayment = false;
        let paymentInfo = null;
        let jobStatus = 'New';
        let isActive = true;
        let finalPaymentStatus = req.body.paymentStatus || 'free';

        // Payment check for Users (Employers)
        if (req.admin.constructor.modelName === 'User') {
            const User = require('../models/User');
            const Plan = require('../models/Plan');
            const fullUser = await User.findById(req.admin._id).populate('activePlan');
            const jobCategory = req.body.jobCategory;
            const reqCat = normalizeCategory(jobCategory);
            const hasActivePlan = fullUser && fullUser.activePlan && fullUser.planExpiryDate && new Date(fullUser.planExpiryDate) > new Date();
            const planAllowsCategory = hasActivePlan && (
                !fullUser.activePlan.allowedJobCategories ||
                fullUser.activePlan.allowedJobCategories.length === 0 ||
                fullUser.activePlan.allowedJobCategories.map(c => normalizeCategory(c)).includes(reqCat)
            );
            const jobsPosted = fullUser ? (fullUser.jobsPostedInCurrentPlan || 0) : 0;
            const postLimit = fullUser ? (fullUser.currentJobPostLimit || 0) : 0;
            const withinLimit = planAllowsCategory && jobsPosted < postLimit;

            if (!withinLimit) {
                // Daily job: must have paid 25% advance (paymentStatus in body)
                if (reqCat === 'daily') {
                    if (req.body.paymentStatus !== 'paid') {
                        requiresPayment = true;
                        paymentInfo = {
                            paymentType: 'daily_job_advance',
                            advancePercent: 25,
                            message: 'Daily job requires 25% advance payment before posting.'
                        };
                    }
                } else {
                    // Regular job: Check WebSetting for dynamic fee
                    const settings = await WebSetting.findOne() || {};
                    const isFeeActive = settings.jobPostFeeStatus !== undefined ? settings.jobPostFeeStatus : true;
                    const feeAmount = settings.jobPostFee !== undefined ? settings.jobPostFee : 299;

                    if (isFeeActive && req.body.paymentStatus !== 'paid') {
                        requiresPayment = true;
                        paymentInfo = {
                            paymentType: 'job_post_fee',
                            amount: feeAmount,
                            message: `Please pay ₹${feeAmount} to post this job.`
                        };
                    }
                }
            }
        }

        if (requiresPayment) {
            jobStatus = 'Hold';
            isActive = false;
            finalPaymentStatus = 'pending';
        }

        let assignedManagerId = '';
        try {
            const Role = require('../models/Role');
            const Admin = require('../models/Admin');
            const leadManagerRole = await Role.findOne({ name: { $regex: /lead manager/i } });
            if (leadManagerRole) {
                const leadManagers = await Admin.find({ role: leadManagerRole._id, status: 'Active' });
                if (leadManagers.length > 0) {
                    const randomManager = leadManagers[Math.floor(Math.random() * leadManagers.length)];
                    assignedManagerId = randomManager._id.toString();
                }
            }
        } catch (e) {
            console.error('Error auto-assigning lead manager:', e);
        }

        const customerId = req.body.customer && req.body.customer.toString().trim() !== '' && req.body.customer !== 'null'
            ? req.body.customer
            : req.admin._id;

        const userRoleName = (req.admin?.role?.name || '').toLowerCase();
        const isSuperAdmin = (req.admin?.email?.toLowerCase() === 'zomocookadmin@gmail.com') ||
            userRoleName === 'super admin' ||
            (req.admin?.type === 'admin' && !req.admin?.role);

        let finalLeadManager = req.body.leadManager || assignedManagerId || '';
        if (!isSuperAdmin) {
            // Non-super-admins (Lead Managers) can NEVER assign to another lead manager; automatically assigned to themselves
            finalLeadManager = req.admin?.name || req.admin?._id?.toString() || '';
        }

        const jobData = {
            ...req.body,
            customer: customerId,
            jobCode,
            status: jobStatus,
            isActive: isActive,
            paymentStatus: finalPaymentStatus,
            image: req.file ? req.file.path : undefined,
            createdBy: req.admin._id,
            creatorModel: req.admin.constructor.modelName || 'User',
            leadManager: finalLeadManager
        };

        if (typeof jobData.staffRequirements === 'string') {
            try { jobData.staffRequirements = JSON.parse(jobData.staffRequirements); } catch(e) {}
        }
        if (typeof jobData.commercialStaffList === 'string') {
            try { jobData.commercialStaffList = JSON.parse(jobData.commercialStaffList); } catch(e) {}
        }
        if (typeof jobData.partyRequirement === 'string') {
            try { jobData.partyRequirement = JSON.parse(jobData.partyRequirement); } catch(e) {}
        }
        if (typeof jobData.eventDays === 'string') {
            try { jobData.eventDays = JSON.parse(jobData.eventDays); } catch(e) {}
        }
        if (typeof jobData.pricing === 'string') {
            try { jobData.pricing = JSON.parse(jobData.pricing); } catch(e) {}
        }

        // Standardize Party Requirement & Event Days
        if (jobData.partyRequirement && typeof jobData.partyRequirement === 'object') {
            const pr = jobData.partyRequirement;
            if (pr.eventDates && (!pr.dates || !pr.dates.length)) {
                pr.dates = pr.eventDates;
            }
            if (!jobData.eventDays || !Array.isArray(jobData.eventDays) || jobData.eventDays.length === 0) {
                jobData.eventDays = pr.dates || pr.eventDates;
            }
            if (!jobData.menuDetails || jobData.menuDetails.trim() === '') {
                const dishSet = new Set();
                const dList = pr.dates || pr.eventDates || jobData.eventDays;
                if (Array.isArray(dList)) {
                    dList.forEach(d => {
                        if (Array.isArray(d.meals)) {
                            d.meals.forEach(m => {
                                const mDishes = m.selectedMenu || m.dishes || [];
                                if (Array.isArray(mDishes)) {
                                    mDishes.forEach(dish => {
                                        const name = typeof dish === 'string' ? dish : (dish?.name || '');
                                        if (name) dishSet.add(name);
                                    });
                                }
                            });
                        }
                    });
                }
                if (dishSet.size > 0) {
                    jobData.menuDetails = Array.from(dishSet).join(', ');
                }
            }
        }

        // Auto-fill title and descriptions if not provided
        const roleName = jobData.jobPosition || (Array.isArray(jobData.staffRequirements) && jobData.staffRequirements[0]?.role) || jobData.event || 'Cook';
        if (!jobData.title || jobData.title.trim() === '') {
            jobData.title = `${roleName} Requirement${jobData.city ? ` in ${jobData.city}` : ''}`;
        }
        if (!jobData.overview || jobData.overview.trim() === '') {
            jobData.overview = `Looking for ${roleName} in ${jobData.city || 'specified location'}.`;
        }
        if (!jobData.responsibilities || jobData.responsibilities.trim() === '') {
            jobData.responsibilities = `Handle daily cooking, meal preparation, hygiene and kitchen management as required.`;
        }
        if (!jobData.requirements || jobData.requirements.trim() === '') {
            jobData.requirements = `Must be experienced in cooking, reliable, punctual and maintain hygiene standards.`;
        }

        // Sanitize date and number fields
        if (!jobData.dateOfEvent || jobData.dateOfEvent === '' || jobData.dateOfEvent === 'null') {
            delete jobData.dateOfEvent;
        }
        if (jobData.latitude !== undefined && jobData.latitude !== null && jobData.latitude !== '') {
            const parsedLat = parseFloat(jobData.latitude);
            if (!isNaN(parsedLat)) jobData.latitude = parsedLat;
            else delete jobData.latitude;
        }
        if (jobData.longitude !== undefined && jobData.longitude !== null && jobData.longitude !== '') {
            const parsedLng = parseFloat(jobData.longitude);
            if (!isNaN(parsedLng)) jobData.longitude = parsedLng;
            else delete jobData.longitude;
        }

        // If coordinates not provided, try geocoding fallback from address + city
        // Geocoding done async after job creation — does not block response

        // For Party & Daily jobs, ensure salaryRange and salary reflect remaining 75% cook payout
        const isPartyJob = jobData.jobCategory === 'party' || jobData.bookingType === 'party' || (jobData.title && jobData.title.toLowerCase().includes('party')) || Boolean(jobData.partyRequirement);
        const isDailyJob = !isPartyJob && (jobData.jobCategory === 'daily' || jobData.bookingType === 'daily' || (jobData.title && jobData.title.toLowerCase().includes('daily')));
        if (isDailyJob || (Array.isArray(jobData.staffRequirements) && jobData.staffRequirements.length > 0)) {
            if (!jobData.startDate && Array.isArray(jobData.staffRequirements) && jobData.staffRequirements.length > 0) {
                const s0 = jobData.staffRequirements[0];
                if (s0.startDate) jobData.startDate = s0.startDate;
                if (s0.endDate && !jobData.endDate) jobData.endDate = s0.endDate;
                if (!jobData.timing) jobData.timing = s0.timing || (s0.startTime && s0.endTime ? `${s0.startTime} – ${s0.endTime}` : '');
            }
            if (jobData.startDate && (!jobData.dateOfEvent || jobData.dateOfEvent === 'null' || jobData.dateOfEvent === '')) {
                try { jobData.dateOfEvent = new Date(jobData.startDate); } catch(e) {}
            }
            if (!jobData.workingHours && jobData.timing) {
                jobData.workingHours = jobData.timing;
            }
            if (!jobData.shiftTime && jobData.timing) {
                jobData.shiftTime = jobData.timing;
            }
        }
        if (isPartyJob || isDailyJob) {
            const rawPricing = typeof jobData.pricing === 'object' ? jobData.pricing : {};
            const total = Number(rawPricing.total || rawPricing.totalAmount || jobData.totalAmount || 0);
            const adv = Number(rawPricing.advance || rawPricing.advancePayable || rawPricing.advanceAmount || jobData.advanceAmount || 0);
            let remaining = Number(rawPricing.duePay || rawPricing.dueAmount || 0);
            if (!remaining) {
                remaining = (total > 0 && adv > 0) ? (total - adv) : (adv > 0 ? Math.round(adv * 3) : (total > 0 ? Math.round(total * 0.75) : 0));
            }
            if (remaining > 0) {
                jobData.salaryRange = `₹${remaining}`;
                jobData.salary = `₹${remaining}`;
            }
            if (typeof jobData.pricing === 'object') {
                jobData.pricing.total = total || (adv > 0 ? Math.round(adv * 4) : remaining);
                jobData.pricing.totalAmount = jobData.pricing.total;
                jobData.pricing.advance = adv || (total > 0 ? Math.round(total * 0.25) : 0);
                jobData.pricing.advancePayable = jobData.pricing.advance;
                jobData.pricing.duePay = remaining;
                jobData.pricing.dueAmount = remaining;
            }
            jobData.totalAmount = Number(jobData.pricing?.total || total);
            jobData.advanceAmount = Number(jobData.pricing?.advance || adv);
        }

        const job = await Job.create(jobData);

        if (!requiresPayment) {
            // Send push notification to all cooks
            const notificationController = require('./notificationController');
            const notifData = formatJobNotification(job);
            notificationController.sendNotificationToRole({
                roleName: 'Cook',
                title: notifData.title,
                message: notifData.message,
                type: 'job_available',
                relatedId: job._id,
                relatedModel: 'Job',
                actionUrl: '/jobs'
            }).catch(err => console.error('Error sending job post push notification:', err));

            if (req.admin.constructor.modelName === 'User') {
                const user = req.admin;
                user.jobsPostedInCurrentPlan = (user.jobsPostedInCurrentPlan || 0) + 1;
                await user.save();
            }
        }

        res.status(201).json({
            success: true,
            message: requiresPayment ? paymentInfo.message : "Job created successfully",
            job,
            requiresPayment,
            paymentInfo
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Get all jobs with search, filter & pagination
 * @route   GET /api/jobs
 * @access  Private (Admin & Cook)
 */
const getJobs = async (req, res) => {
    try {
        const { jobCategory, city, state, status, isActive, search, jobType, jobPosition, salaryRange, experienceRange, serviceCategory, minSalary, maxSalary, limit = 100000, skip = 0, paymentStatus, leadManager } = req.query;
        let query = {};
        // Super Admin: has type='admin' OR is the hardcoded super admin email OR has super admin role
        const isSuperAdmin =
            req.admin.constructor.modelName === 'Admin' && (
                !req.admin.role ||
                req.admin.email === 'zomocookadmin@gmail.com' ||
                (req.admin.role && req.admin.role.name && req.admin.role.name.toLowerCase() === 'super admin')
            );
        // Role name detection
        const roleName = (req.admin.role && req.admin.role.name) ? req.admin.role.name.toLowerCase() : '';
        const isCook = roleName === 'cook' || roleName === 'chef' || roleName.includes('cook') || roleName.includes('chef') || req.admin.userType === 'cook' || req.admin.userType === 'chef';
        const canViewJobs = hasPermission(req.admin, 'job_management:view');
        // isCustomer = mobile app user (no admin panel role, just a regular app user)
        // Staff users (Lead Manager, Telecaller etc) are in User collection but HAVE a role assigned
        const isCustomer = req.admin.constructor.modelName === 'User' && 
            (!req.admin.role || roleName === 'user' || roleName === 'customer');

        if (isCustomer) {
            query.$or = [
                { createdBy: req.admin._id },
                { customer: req.admin._id }
            ];
            if (req.admin.phone) {
                const cleanP = req.admin.phone.replace('+91', '').trim();
                query.$or.push({ contactPhone: new RegExp(cleanP, 'i') });
            }
        } else if (!isSuperAdmin && !isCook) {
            // Staff User / Lead Manager — show only assigned leads
            query.$and = query.$and || [];
            const makeFlexibleRegex = (s) => {
                const cleaned = String(s || '').toLowerCase().replace(/[\s_-]/g, '');
                if (!cleaned) return new RegExp('^$');
                const pattern = '^[\\s_-]*' + cleaned.split('').map(c => c.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')).join('[\\s_-]*') + '[\\s_-]*$';
                return new RegExp(pattern, 'i');
            };
            query.$and.push({
                $or: [
                    { leadManager: req.admin._id.toString() },
                    { leadManager: makeFlexibleRegex(req.admin.name) },
                    { leadManager: makeFlexibleRegex(req.admin.email) }
                ]
            });
        }

        // Search filter — use $and to avoid conflict with leadManager $or
        if (search) {
            query.$and = query.$and || [];
            query.$and.push({
                $or: [
                    { title: new RegExp(search, 'i') },
                    { overview: new RegExp(search, 'i') },
                    { responsibilities: new RegExp(search, 'i') }
                ]
            });
        }

        if (jobCategory) query.jobCategory = jobCategory;
        if (city) query.city = new RegExp(city, 'i');
        if (state) query.state = new RegExp(state, 'i');
        if (status) query.status = status;
        if (isActive !== undefined) query.isActive = isActive === 'true';
        if (leadManager) query.leadManager = leadManager;

        if (paymentStatus) {
            if (paymentStatus === 'unpaid' || paymentStatus === 'free') {
                query.paymentStatus = 'free';
            } else if (paymentStatus === 'paid') {
                query.paymentStatus = 'paid';
            } else {
                query.paymentStatus = paymentStatus;
            }
        }
        if (jobType) query.jobType = new RegExp(jobType, 'i');
        if (jobPosition) query.jobPosition = new RegExp(jobPosition, 'i');
        if (salaryRange) query.salaryRange = new RegExp(salaryRange, 'i');
        if (experienceRange) query.experienceRange = new RegExp(experienceRange, 'i');
        if (serviceCategory) query.cookingCategory = new RegExp(serviceCategory, 'i');
        if (minSalary || maxSalary) {
            // salaryRange is stored as string like "15000-20000", filter numerically
            if (minSalary) query.$expr = { $gte: [{ $convert: { input: { $arrayElemAt: [{ $split: ['$salaryRange', '-'] }, 0] }, to: "int", onError: 0, onNull: 0 } }, parseInt(minSalary)] };
        }

        // Active jobs filter for cook viewing / public app feed:
        // NEVER show other people's jobs that are pending payment, unpaid, or on Hold!
        // But if the user posted the job themselves, allow them to see it in their hirings.
        if (isCook || (!isSuperAdmin && !canViewJobs && !isCustomer)) {
            query.$and = query.$and || [];
            query.$and.push({
                $or: [
                    { createdBy: req.admin._id },
                    { customer: req.admin._id },
                    {
                        isActive: true,
                        status: { $nin: ['Hold', 'hold', 'Cancelled', 'cancelled', 'Deleted', 'deleted', 'Completed', 'completed', 'Closed', 'closed'] },
                        paymentStatus: { $nin: ['pending', 'unpaid', 'failed'] }
                    }
                ]
            });
        }

        let jobs = await Job.find(query)
            .populate('customer', 'name email contactPhone')
            .populate('assignedStaff.candidate', 'name phone profilePhoto experience rating totalReviews')
            .sort({ createdAt: -1 })
            .limit(parseInt(limit))
            .skip(parseInt(skip));

        const totalCount = await Job.countDocuments(query);

        // Add isSaved flag and status counts
        let savedJobIds = [];
        if (isCook) {
            const last10 = req.admin.phone ? req.admin.phone.slice(-10) : '';
            const candidate = await Candidate.findOne({
                $or: [
                    { _id: req.admin._id },
                    { createdBy: req.admin._id },
                    { phone: last10 ? new RegExp(last10 + '$') : req.admin.phone }
                ]
            });
            savedJobIds = candidate?.savedJobs || [];
        }

        const Application = require('../models/Application');
        const User = require('../models/User');
        const jobsWithCounts = await Promise.all(jobs.map(async (job) => {
            const apps = await Application.find({ job: job._id });
            const jobCat = (job.jobCategory || '').toLowerCase();
            const bType = (job.bookingType || '').toLowerCase();
            const jType = (job.jobType || '').toLowerCase();
            const title = (job.title || '').toLowerCase();
            const isDailyOrParty = jobCat === 'daily' || jobCat === 'party' || bType === 'daily' || bType === 'party' || jType.includes('daily') || jType.includes('party') || title.includes('daily') || title.includes('party');

            let assignedCandidates = apps.filter(app => ['Applied', 'Profile Reviewed'].includes(app.status)).length;
            if (isCustomer && isDailyOrParty) {
                // Customer should not see raw applicants count for daily and party jobs (Admin assigned flow)
                assignedCandidates = 0;
            }
            const interviews = apps.filter(app => ['Shortlisted', 'Demo Scheduled', 'Demo In Progress', 'Demo Completed', 'Reschedule Requested', 'On Hold'].includes(app.status)).length;
            const selected = apps.filter(app => ['Package Selected', 'Package Paid'].includes(app.status) || (app.status === 'Hired' && app.offerStatus !== 'accepted')).length;
            const hired = apps.filter(app => ['Offer Accepted', 'Joined'].includes(app.status) || (app.status === 'Hired' && app.offerStatus === 'accepted') || app.offerStatus === 'accepted').length;
            const rejected = apps.filter(app => ['Rejected', 'Cancelled', 'Demo Cancelled', 'Not Interested', 'Offer Rejected', 'Rejected by Cook'].includes(app.status) || app.offerStatus === 'rejected').length;

            let customerData = job.customer;
            if (!customerData) {
                const targetId = job.toObject().customer || (job.creatorModel === 'User' ? job.createdBy : null);
                if (targetId) {
                    const userDoc = await User.findById(targetId).select('name email phone');
                    if (userDoc) {
                        customerData = {
                            _id: userDoc._id,
                            name: userDoc.name,
                            email: userDoc.email,
                            contactPhone: userDoc.phone
                        };
                    }
                }
            }

            const jobObj = job.toObject();
            if (jobObj.assignedStaff && Array.isArray(jobObj.assignedStaff)) {
                jobObj.assignedStaff = jobObj.assignedStaff.map(s => {
                    const cand = s.candidate;
                    const r = (cand && cand.rating !== undefined) ? cand.rating : (s.rating || 5.0);
                    const tr = (cand && cand.totalReviews !== undefined) ? cand.totalReviews : (s.totalReviews || 0);
                    return {
                        ...s,
                        rating: Number(r) || 5.0,
                        totalReviews: Number(tr) || 0
                    };
                });
            }

            if (isCook) {
                const cookApp = apps.find(a => (a.candidate && a.candidate.toString() === req.admin._id.toString()) || (a.phone && req.admin.phone && a.phone.includes(req.admin.phone.slice(-10))));
                const cStatus = (cookApp?.status || '').toLowerCase();
                const cTrialStatus = (cookApp?.trialStatus || '').toLowerCase();
                const isTrial = cStatus.includes('demo') || cStatus.includes('trial') || cStatus === 'hired' || cStatus === 'offer accepted' || cTrialStatus === 'scheduled' || cTrialStatus === 'in_progress';
                const isAssigned = cStatus === 'assigned' || cStatus === 'started' || cStatus === 'in progress' || cStatus === 'completed' || (jobObj.assignedStaff && jobObj.assignedStaff.some(s => s.candidate && (s.candidate._id?.toString() === req.admin._id.toString() || s.candidate.toString() === req.admin._id.toString())));
                const isUnlocked = isDailyOrParty ? isAssigned : (isTrial || isAssigned);

                if (!isUnlocked) {
                    if (customerData) {
                        customerData = {
                            _id: customerData._id,
                            name: customerData.name || 'Customer'
                        };
                    }
                    delete jobObj.ownerPhone;
                    delete jobObj.contactPhone;
                    delete jobObj.ownerEmail;
                    if (jobObj.venueAddress) {
                        jobObj.venueAddress = jobObj.city || '';
                    }
                }
            }

            return {
                ...jobObj,
                customer: customerData,
                assignedCandidates,
                interviews,
                selected,
                hired,
                rejected,
                appliedCount: isCustomer && isDailyOrParty ? 0 : apps.length,
                assignedCount: assignedCandidates,
                isSaved: isCook ? savedJobIds.some(id => id.toString() === job._id.toString()) : undefined
            };
        }));

        res.status(200).json({
            success: true,
            count: jobsWithCounts.length,
            total: totalCount,
            jobs: jobsWithCounts
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Get single job
 * @route   GET /api/jobs/:id
 * @access  Private (Admin & Cook)
 */
const getJob = async (req, res) => {
    try {
        const job = await Job.findById(req.params.id)
            .populate('customer')
            .populate('assignedStaff.candidate', 'name phone profilePhoto experience rating totalReviews');

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        const isSuperAdmin =
            req.admin.constructor.modelName === 'Admin' && (
                !req.admin.role ||
                req.admin.email === 'zomocookadmin@gmail.com' ||
                (req.admin.role && req.admin.role.name && req.admin.role.name.toLowerCase() === 'super admin')
            );
        const gJobRoleName = (req.admin.role && req.admin.role.name) ? req.admin.role.name.toLowerCase() : '';
        const isCook = gJobRoleName === 'cook';
        // isCustomer = only actual mobile app users (no role, or role is "user"/"customer")
        const isCustomerUser = req.admin.constructor.modelName === 'User' && 
            (!req.admin.role || gJobRoleName === 'user' || gJobRoleName === 'customer');
        
        const canViewThisJob = hasPermission(req.admin, 'job_management:view');
        if (!isSuperAdmin && !isCook && !isCustomerUser && !canViewThisJob) {
            // Staff user without job_management:view - check they have access to this lead
            const cleanStr = (s) => String(s || '').toLowerCase().replace(/[\s_-]/g, '');
            const lm = cleanStr(job.leadManager);
            const meName = cleanStr(req.admin.name);
            const meId = cleanStr(req.admin._id);
            const meEmail = cleanStr(req.admin.email);
            if (lm !== meName && lm !== meId && lm !== meEmail) {
                return res.status(403).json({ success: false, message: 'Access denied to this job lead.' });
            }
        }

        // Check if cook has saved this job
        let isSaved = false;
        if (isCook) {
            const last10 = req.admin.phone ? req.admin.phone.slice(-10) : '';
            const candidate = await Candidate.findOne({
                $or: [
                    { _id: req.admin._id },
                    { createdBy: req.admin._id },
                    { phone: last10 ? new RegExp(last10 + '$') : req.admin.phone }
                ]
            });
            isSaved = candidate?.savedJobs?.includes(job._id) || false;
        }

        const Application = require('../models/Application');
        const apps = await Application.find({ job: job._id });
        const assignedCandidates = apps.filter(app => ['Applied', 'Profile Reviewed'].includes(app.status)).length;
        const interviews = apps.filter(app => ['Shortlisted', 'Demo Scheduled', 'Demo In Progress', 'Demo Completed', 'Reschedule Requested', 'On Hold'].includes(app.status)).length;
        const selected = apps.filter(app => ['Package Selected', 'Package Paid'].includes(app.status) || (app.status === 'Hired' && app.offerStatus !== 'accepted')).length;
        const hired = apps.filter(app => ['Offer Accepted', 'Joined'].includes(app.status) || (app.status === 'Hired' && app.offerStatus === 'accepted') || app.offerStatus === 'accepted').length;
        const rejected = apps.filter(app => ['Rejected', 'Cancelled', 'Demo Cancelled', 'Not Interested', 'Offer Rejected', 'Rejected by Cook'].includes(app.status) || app.offerStatus === 'rejected').length;

        let customerData = job.customer;
        if (!customerData) {
            const targetId = job.toObject().customer || (job.creatorModel === 'User' ? job.createdBy : null);
            if (targetId) {
                const User = require('../models/User');
                const userDoc = await User.findById(targetId).select('name email phone');
                if (userDoc) {
                    customerData = {
                        _id: userDoc._id,
                        name: userDoc.name,
                        email: userDoc.email,
                        contactPhone: userDoc.phone
                    };
                }
            }
        }

        const jobObj = job.toObject();
        if (jobObj.assignedStaff && Array.isArray(jobObj.assignedStaff)) {
            jobObj.assignedStaff = jobObj.assignedStaff.map(s => {
                const cand = s.candidate;
                const r = (cand && cand.rating !== undefined) ? cand.rating : (s.rating || 5.0);
                const tr = (cand && cand.totalReviews !== undefined) ? cand.totalReviews : (s.totalReviews || 0);
                return {
                    ...s,
                    rating: Number(r) || 5.0,
                    totalReviews: Number(tr) || 0
                };
            });
        }

        if (isCook) {
            const cookApp = apps.find(a => (a.candidate && a.candidate.toString() === req.admin._id.toString()) || (a.phone && req.admin.phone && a.phone.includes(req.admin.phone.slice(-10))));
            const cStatus = (cookApp?.status || '').toLowerCase();
            const cTrialStatus = (cookApp?.trialStatus || '').toLowerCase();
            const jobCat = (jobObj.jobCategory || jobObj.jobType || jobObj.bookingType || '').toLowerCase();
            const isDailyOrPartyJob = jobCat.includes('party') || jobCat.includes('daily') || Boolean(jobObj.partyRequirement);
            const isTrial = cStatus.includes('demo') || cStatus.includes('trial') || cStatus === 'hired' || cStatus === 'offer accepted' || cTrialStatus === 'scheduled' || cTrialStatus === 'in_progress';
            const isAssigned = cStatus === 'assigned' || cStatus === 'started' || cStatus === 'in progress' || cStatus === 'completed' || (jobObj.assignedStaff && jobObj.assignedStaff.some(s => s.candidate && (s.candidate._id?.toString() === req.admin._id.toString() || s.candidate.toString() === req.admin._id.toString())));
            const isUnlocked = isDailyOrPartyJob ? isAssigned : (isTrial || isAssigned);

            if (!isUnlocked) {
                if (customerData) {
                    customerData = {
                        _id: customerData._id,
                        name: customerData.name || 'Customer'
                    };
                }
                delete jobObj.ownerPhone;
                delete jobObj.contactPhone;
                delete jobObj.ownerEmail;
                if (jobObj.venueAddress) {
                    jobObj.venueAddress = jobObj.city || '';
                }
            }
        }

        const jobWithCounts = {
            ...jobObj,
            customer: customerData,
            assignedCandidates,
            interviews,
            selected,
            hired,
            rejected,
            appliedCount: apps.length,
            assignedCount: assignedCandidates
        };

        const Transaction = require('../models/Transaction');
        const transaction = await Transaction.findOne({
            relatedJob: job._id,
            status: 'success'
        }).populate('user', 'name phone').populate('customer', 'name phone');

        res.status(200).json({
            success: true,
            job: jobWithCounts,
            isSaved,
            transaction: transaction || null
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Update job
 * @route   PUT /api/jobs/:id
 * @access  Private (Admin)
 */
const updateJob = async (req, res) => {
    try {
        let job = await Job.findById(req.params.id);

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        // Only Super Admin can assign or change Lead Manager
        const userRoleName = (req.admin?.role?.name || '').toLowerCase();
        const isSuperAdmin = (req.admin?.email?.toLowerCase() === 'zomocookadmin@gmail.com') ||
            userRoleName === 'super admin' ||
            (req.admin?.type === 'admin' && !req.admin?.role);

        if (!isSuperAdmin && req.body.leadManager !== undefined) {
            delete req.body.leadManager;
        }

        // Handle image update
        if (req.file) {
            req.body.image = req.file.path;
        }

        if (typeof req.body.staffRequirements === 'string') {
            try { req.body.staffRequirements = JSON.parse(req.body.staffRequirements); } catch(e) {}
        }
        if (typeof req.body.commercialStaffList === 'string') {
            try { req.body.commercialStaffList = JSON.parse(req.body.commercialStaffList); } catch(e) {}
        }
        if (typeof req.body.partyRequirement === 'string') {
            try { req.body.partyRequirement = JSON.parse(req.body.partyRequirement); } catch(e) {}
        }
        if (typeof req.body.eventDays === 'string') {
            try { req.body.eventDays = JSON.parse(req.body.eventDays); } catch(e) {}
        }
        if (req.body.eventDates && !req.body.eventDays) {
            req.body.eventDays = typeof req.body.eventDates === 'string' ? JSON.parse(req.body.eventDates) : req.body.eventDates;
        }
        if (typeof req.body.pricing === 'string') {
            try { req.body.pricing = JSON.parse(req.body.pricing); } catch(e) {}
        }

        if (req.body.assignedStaff && Array.isArray(req.body.assignedStaff)) {
            req.body.assignedStaff = req.body.assignedStaff.map(s => {
                if (typeof s === 'object' && s !== null) {
                    if (!s.startOtp) s.startOtp = Math.floor(100000 + Math.random() * 900000).toString();
                    if (!s.endOtp) s.endOtp = Math.floor(100000 + Math.random() * 900000).toString();
                }
                return s;
            });
            if (!req.body.startOtp && req.body.assignedStaff[0]?.startOtp) {
                req.body.startOtp = req.body.assignedStaff[0].startOtp;
            }
            if (!req.body.endOtp && req.body.assignedStaff[0]?.endOtp) {
                req.body.endOtp = req.body.assignedStaff[0].endOtp;
            }
        }

        const wasNotAssigned = job.status !== 'Assigned';
        const isNowAssigned = req.body.status === 'Assigned' || (req.body.assignedStaff && Array.isArray(req.body.assignedStaff) && req.body.assignedStaff.length > 0);

        const wasNotPaid = job.paymentStatus !== 'paid';
        const isNowPaid = req.body.paymentStatus === 'paid';

        if (req.body.isRemainingPaid === true || req.body.remainingPaid === true) {
            req.body.isRemainingPaid = true;
            req.body.remainingPaid = true;
            req.body.remainingPaidAt = new Date();
            const existingPricing = (job.pricing && typeof job.pricing === 'object') ? job.pricing : {};
            const incomingPricing = (req.body.pricing && typeof req.body.pricing === 'object') ? req.body.pricing : {};
            req.body.pricing = {
                ...existingPricing,
                ...incomingPricing,
                isRemainingPaid: true,
                remainingPaid: true,
                duePaid: true,
                dueAmount: 0,
                duePay: 0
            };
        }

        if (wasNotPaid && isNowPaid) {
            req.body.paymentStatus = 'paid';
            req.body.isActive = true;
            if (job.status === 'hold' || job.status === 'Pending' || req.body.status === 'Pending' || req.body.status === 'hold') {
                req.body.status = 'New';
            }
            req.body.createdAt = new Date();
        }

        job = await Job.findByIdAndUpdate(req.params.id, req.body, {
            new: true,
            runValidators: true
        });

        // Send notification to Cook and Customer if staff was assigned or status transitioned to Assigned
        if (wasNotAssigned && isNowAssigned) {
            try {
                const notificationController = require('./notificationController');
                // 1. Notify assigned cooks
                if (job.assignedStaff && job.assignedStaff.length > 0) {
                    for (const staff of job.assignedStaff) {
                        const cId = staff.candidate?._id || staff.candidate;
                        if (cId) {
                            await notificationController.sendNotificationToUser({
                                userId: cId,
                                userModel: 'Candidate',
                                title: '🔔 New Booking Assigned to You!',
                                message: 'Great news! You have been assigned to a new booking through Zomocook. Open the app to view the booking details, date, time, location, and service requirements.',
                                type: 'job_assigned',
                                relatedId: job._id,
                                relatedModel: 'Job',
                                actionUrl: '/bookings',
                                phone: staff.phone
                            }).catch(() => {});
                        }
                    }
                }

                // 2. Notify customer
                let custUserId = job.createdBy;
                let custUserModel = job.creatorModel || 'User';
                let custPhone = job.contactPhone || job.phone;
                if (job.customer) {
                    const Customer = require('../models/Customer');
                    const custDoc = await Customer.findById(job.customer);
                    if (custDoc) {
                        custUserId = custDoc.createdBy || custDoc._id || custUserId;
                        custUserModel = custDoc.createdBy ? 'User' : 'Customer';
                        custPhone = custDoc.contactPhone || custDoc.phone || custPhone;
                    }
                }
                if (custUserId || custPhone) {
                    await notificationController.sendNotificationToUser({
                        userId: custUserId,
                        userModel: custUserModel,
                        title: 'Zomocook Partner Assigned! 👨‍🍳',
                        message: 'Great news! A Zomocook Partner has been assigned to your booking. Open the app to view the details.',
                        type: 'job_assigned',
                        relatedId: job._id,
                        relatedModel: 'Job',
                        actionUrl: '/bookings',
                        phone: custPhone
                    }).catch(() => {});
                }
            } catch (assignNotifErr) {
                console.error('Error sending assigned notification in updateJob:', assignNotifErr.message);
            }
        }

        // Send push notification to all cooks if payment status just transitioned to 'paid'
        if (wasNotPaid && isNowPaid) {
            const txnType = job.jobType === 'daily' ? 'daily_job_advance' : 'job_post_fee';
            const Transaction = require('../models/Transaction');
            const existingTxn = await Transaction.findOne({
                relatedJob: job._id,
                type: txnType,
                status: 'success'
            });

            if (!existingTxn) {
                const adminUser = req.admin || req.user;
                const isCustomer = adminUser && adminUser.constructor && adminUser.constructor.modelName === 'Customer';
                const finalAmount = job.jobType === 'daily' ? (job.advanceAmount || 0) : (job.jobPostFee || 299);
                const txnData = {
                    type: txnType,
                    amount: finalAmount,
                    status: 'success',
                    relatedJob: job._id,
                    razorpayOrderId: 'OFFLINE_' + Date.now(),
                    razorpayPaymentId: 'MANUAL_' + Date.now(),
                    description: job.jobType === 'daily' 
                        ? `Daily job 25% advance marked by: ${adminUser ? adminUser.name || 'Admin' : 'Admin'}`
                        : `Job post fee marked by: ${adminUser ? adminUser.name || 'Admin' : 'Admin'}`
                };
                if (adminUser) {
                    if (isCustomer) {
                        txnData.customer = adminUser._id;
                    } else {
                        txnData.user = adminUser._id;
                    }
                }
                await Transaction.create(txnData).catch(e => console.error('Txn create error:', e));
            }

            // Send push notification to all cooks
            const notificationController = require('./notificationController');
            const notifData = formatJobNotification(job);
            notificationController.sendNotificationToRole({
                roleName: 'Cook',
                title: notifData.title,
                message: notifData.message,
                type: 'job_available',
                relatedId: job._id,
                relatedModel: 'Job',
                actionUrl: '/jobs'
            }).catch(err => console.error('Error sending job post push notification in updateJob:', err));

            // Send push notification to customer / poster that payment is confirmed
            let jobPosterId = job.createdBy;
            let jobPosterModel = job.creatorModel || 'User';
            if (!jobPosterId && job.customer) {
                const Customer = require('../models/Customer');
                const custDoc = await Customer.findById(job.customer);
                if (custDoc) {
                    jobPosterId = custDoc.createdBy || custDoc._id;
                    jobPosterModel = custDoc.creatorModel || 'User';
                }
            }
            if (jobPosterId) {
                notificationController.sendNotificationToUser({
                    userId: jobPosterId,
                    userModel: jobPosterModel,
                    title: '✅ Payment Confirmed & Job Live!',
                    message: `Payment confirmed for "${job.title || job.jobCode || 'requirement'}". Your job is now active and verified cooks are being assigned!`,
                    type: 'job_payment_confirmed',
                    relatedId: job._id,
                    relatedModel: 'Job',
                    actionUrl: '/bookings'
                }).catch(err => console.error('Error sending customer payment notification in updateJob:', err));
            }

            if (job.creatorModel === 'User') {
                const User = require('../models/User');
                const user = await User.findById(job.createdBy);
                if (user) {
                    user.jobsPostedInCurrentPlan = (user.jobsPostedInCurrentPlan || 0) + 1;
                    await user.save().catch(e => console.error('Error updating user jobs count:', e));
                }
            }
        }

        // Send push notification to customer and cook when chef/staff is assigned
        if (wasNotAssigned && isNowAssigned) {
            let jobPosterId = job.createdBy;
            let jobPosterModel = job.creatorModel || 'User';
            if (!jobPosterId && job.customer) {
                const Customer = require('../models/Customer');
                const custDoc = await Customer.findById(job.customer);
                if (custDoc) {
                    jobPosterId = custDoc.createdBy || custDoc._id;
                    jobPosterModel = custDoc.creatorModel || 'User';
                }
            }
            if (jobPosterId) {
                const notificationController = require('./notificationController');
                notificationController.sendNotificationToUser({
                    userId: jobPosterId,
                    userModel: jobPosterModel,
                    title: 'Zomocook Partner Assigned! 👨‍🍳',
                    message: 'Great news! A Zomocook Partner has been assigned to your booking. Open the app to view the details.',
                    type: 'candidate_assigned',
                    relatedId: job._id,
                    relatedModel: 'Job',
                    actionUrl: '/bookings'
                }).catch(err => console.error('Error sending chef assigned push notification to customer:', err));
            }

            // Also notify assigned cook(s)
            if (job.assignedStaff && job.assignedStaff.length > 0) {
                const notificationController = require('./notificationController');
                for (const staff of job.assignedStaff) {
                    const cId = staff.candidate?._id || staff.candidate;
                    if (cId) {
                        notificationController.sendNotificationToUser({
                            userId: cId,
                            userModel: 'Candidate',
                            title: '🔔 New Booking Assigned to You!',
                            message: 'Great news! You have been assigned to a new booking through Zomocook. Open the app to view the booking details, date, time, location, and service requirements.',
                            type: 'job_assigned',
                            relatedId: job._id,
                            relatedModel: 'Job',
                            actionUrl: '/bookings'
                        }).catch(err => console.error('Error sending booking assigned notification to cook:', err));
                    }
                }
            }
        }

        res.status(200).json({
            success: true,
            message: "Job updated successfully",
            job
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Delete job
 * @route   DELETE /api/jobs/:id
 * @access  Private (Admin)
 */
const deleteJob = async (req, res) => {
    try {
        const job = await Job.findById(req.params.id);

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        const isLeadManager = req.admin.role && req.admin.role.name && req.admin.role.name.toLowerCase().includes('lead manager');

        if (isLeadManager) {
            job.leadManager = undefined;
            await job.save();
            return res.status(200).json({
                success: true,
                message: "Job unassigned successfully (removed from your panel)"
            });
        }

        await job.deleteOne();

        res.status(200).json({
            success: true,
            message: "Job deleted successfully"
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const toggleJobStatus = async (req, res) => {
    try {
        const job = await Job.findById(req.params.id);

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        const newStatus = !job.isActive;
        const updateDoc = {
            isActive: newStatus,
            status: newStatus ? 'New' : 'Inactive'
        };

        await Job.updateOne(
            { _id: req.params.id },
            { $set: updateDoc }
        );

        // Send push notification to the job creator
        if (job.createdBy) {
            const notificationController = require('./notificationController');
            const statusLabel = newStatus ? '✅ Job Activated' : '⏸️ Job Deactivated';
            const statusMsg = newStatus
                ? `Your job "${job.title}" has been activated and is now live.`
                : `Your job "${job.title}" has been deactivated by admin.`;
            notificationController.sendNotificationToUser({
                userId: job.createdBy,
                userModel: job.creatorModel || 'User',
                title: statusLabel,
                message: statusMsg,
                type: 'job_status',
                relatedId: job._id,
                relatedModel: 'Job',
                actionUrl: '/jobs'
            }).catch(err => console.error('Error sending toggle status notification:', err));
        }

        res.status(200).json({
            success: true,
            message: `Job status updated to ${newStatus ? 'New' : 'Inactive'}`,
            isActive: newStatus,
            status: updateDoc.status
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Update job status string
 * @route   PATCH /api/jobs/:id/status-string
 * @access  Private (Admin)
 */
const updateJobStatus = async (req, res) => {
    try {
        const { status } = req.body;

        const updateDoc = { status };
        if (status === 'Active' || status === 'New' || status === 'Urgent' || status === 'Open' || status === 'In Progress') {
            updateDoc.isActive = true;
        } else if (status === 'Inactive' || status === 'Cancelled' || status === 'Expired' || status === 'Closed' || status === 'Hold') {
            updateDoc.isActive = false;
        }

        const job = await Job.findById(req.params.id);
        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        await Job.updateOne(
            { _id: req.params.id },
            { $set: updateDoc }
        );

        // Send push notification to the job creator about status change
        if (job.createdBy || job.customer) {
            let jobPosterId = job.createdBy;
            let jobPosterModel = job.creatorModel || 'User';
            if (!jobPosterId && job.customer) {
                const Customer = require('../models/Customer');
                const custDoc = await Customer.findById(job.customer);
                if (custDoc) {
                    jobPosterId = custDoc.createdBy || custDoc._id;
                    jobPosterModel = custDoc.creatorModel || 'User';
                }
            }

            if (jobPosterId) {
                const notificationController = require('./notificationController');
                if (status === 'Assigned') {
                    notificationController.sendNotificationToUser({
                        userId: jobPosterId,
                        userModel: jobPosterModel,
                        title: 'Zomocook Partner Assigned! 👨‍🍳',
                        message: 'Great news! A Zomocook Partner has been assigned to your booking. Open the app to view the details.',
                        type: 'candidate_assigned',
                        relatedId: job._id,
                        relatedModel: 'Job',
                        actionUrl: '/bookings'
                    }).catch(err => console.error('Error sending chef assigned push notification to customer:', err));

                    // Also notify assigned cook(s)
                    if (job.assignedStaff && job.assignedStaff.length > 0) {
                        for (const staff of job.assignedStaff) {
                            const cId = staff.candidate?._id || staff.candidate;
                            if (cId) {
                                notificationController.sendNotificationToUser({
                                    userId: cId,
                                    userModel: 'Candidate',
                                    title: '🔔 New Booking Assigned to You!',
                                    message: 'Great news! You have been assigned to a new booking through Zomocook. Open the app to view the booking details, date, time, location, and service requirements.',
                                    type: 'job_assigned',
                                    relatedId: job._id,
                                    relatedModel: 'Job',
                                    actionUrl: '/bookings'
                                }).catch(err => console.error('Error sending booking assigned notification to cook:', err));
                            }
                        }
                    }
                } else {
                    const statusEmoji = {
                        'Active': '✅', 'New': '🆕', 'Urgent': '🚨', 'Open': '🔓',
                        'In Progress': '🔄', 'Inactive': '⏸️', 'Cancelled': '❌',
                        'Expired': '⏰', 'Closed': '🔒', 'Hold': '⏳'
                    };
                    const emoji = statusEmoji[status] || '📋';
                    notificationController.sendNotificationToUser({
                        userId: jobPosterId,
                        userModel: jobPosterModel,
                        title: `${emoji} Job Status Updated`,
                        message: `Your job "${job.title}" status has been changed to "${status}".`,
                        type: 'job_status',
                        relatedId: job._id,
                        relatedModel: 'Job',
                        actionUrl: '/jobs'
                    }).catch(err => console.error('Error sending status update notification:', err));
                }
            }
        }

        res.status(200).json({
            success: true,
            message: `Job status updated to ${status}`,
            status: status,
            isActive: updateDoc.isActive
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Save job for cook
 * @route   POST /api/jobs/:id/save
 * @access  Private (Cook)
 */
const saveJob = async (req, res) => {
    try {
        const jobId = req.params.id;
        const last10 = req.admin.phone ? req.admin.phone.slice(-10) : '';
        const candidate = await Candidate.findOne({
            $or: [
                { _id: req.admin._id },
                { createdBy: req.admin._id },
                { phone: last10 ? new RegExp(last10 + '$') : req.admin.phone }
            ]
        });
        if (!candidate) return res.status(404).json({ success: false, message: 'Candidate not found' });

        if (!candidate.savedJobs) candidate.savedJobs = [];
        if (!candidate.savedJobs.includes(jobId)) {
            candidate.savedJobs.push(jobId);
            await candidate.save();
        }

        res.status(200).json({ success: true, message: 'Job saved successfully' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Unsave job for cook
 * @route   DELETE /api/jobs/:id/save
 * @access  Private (Cook)
 */
const unsaveJob = async (req, res) => {
    try {
        const jobId = req.params.id;
        const last10 = req.admin.phone ? req.admin.phone.slice(-10) : '';
        const candidate = await Candidate.findOne({
            $or: [
                { _id: req.admin._id },
                { createdBy: req.admin._id },
                { phone: last10 ? new RegExp(last10 + '$') : req.admin.phone }
            ]
        });
        if (!candidate) return res.status(404).json({ success: false, message: 'Candidate not found' });

        await Candidate.findByIdAndUpdate(
            candidate._id,
            { $pull: { savedJobs: jobId } },
            { new: true }
        );

        res.status(200).json({ success: true, message: 'Job unsaved successfully' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Get saved jobs for cook
 * @route   GET /api/jobs/saved
 * @access  Private (Cook)
 */
const getSavedJobs = async (req, res) => {
    try {
        const last10 = req.admin.phone ? req.admin.phone.slice(-10) : '';
        const candidate = await Candidate.findOne({
            $or: [
                { _id: req.admin._id },
                { createdBy: req.admin._id },
                { phone: last10 ? new RegExp(last10 + '$') : req.admin.phone }
            ]
        }).populate({
            path: 'savedJobs',
            model: 'Job'
        });

        if (!candidate) return res.status(404).json({ success: false, message: 'Candidate not found' });

        res.status(200).json({
            success: true,
            count: candidate.savedJobs?.length || 0,
            jobs: candidate.savedJobs || []
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    createJob,
    getJobs,
    getJob,
    updateJob,
    deleteJob,
    toggleJobStatus,
    updateJobStatus,
    saveJob,
    unsaveJob,
    getSavedJobs
};

// Add applyForJob to exports at the end
const oldExports = module.exports;
const Application = require('../models/Application');

const applyForJob = async (req, res) => {
    try {
        const jobId = req.params.id;

        const job = await Job.findById(jobId);
        if (!job) return res.status(404).json({ success: false, message: 'Job not found' });

        const hasStaffCompleted = Array.isArray(job.assignedStaff) && job.assignedStaff.some(s => s.status === 'Completed' || s.completedAt);
        const isClosedStatus = ['Completed', 'completed', 'Closed', 'closed', 'Cancelled', 'cancelled', 'Hold', 'hold', 'Inactive', 'inactive'].includes(job.status);
        if (!job.isActive || isClosedStatus || hasStaffCompleted || job.paymentStatus === 'pending') {
            return res.status(400).json({
                success: false,
                message: job.paymentStatus === 'pending'
                    ? 'Yeh booking abhi active nahi hai (payment pending hai).'
                    : 'This booking/hiring already completed by another staff.'
            });
        }

        const last10 = req.admin.phone ? req.admin.phone.slice(-10) : '';
        const candidate = await Candidate.findOne({
            $or: [
                { _id: req.admin._id },
                { createdBy: req.admin._id },
                { phone: last10 ? new RegExp(last10 + '$') : req.admin.phone }
            ]
        });
        if (!candidate) return res.status(404).json({ success: false, message: 'Candidate not found' });

        const rawRole = req.body.appliedRole || req.body.role || '';
        const targetRole = rawRole.replace(/\s*\(daily basis\)/i, '').trim();

        const canApply = candidate.profileVerification?.canApplyForJobs || 
                         candidate.profileVerification?.status === 'approved' || 
                         candidate.kycStatus === 'approved';
        if (!canApply) {
            return res.status(403).json({
                success: false,
                message: 'Your profile is pending admin approval. You cannot apply for jobs until your profile is approved.',
                profileStatus: candidate.profileVerification?.status || 'pending_approval',
                requiresApproval: true
            });
        }

        const existingApp = await Application.findOne({ job: jobId, candidate: candidate._id });
        if (existingApp) {
            return res.status(400).json({ success: false, message: 'You have already applied for 1 position' });
        }

        const application = await Application.create({
            job: jobId,
            candidate: candidate._id,
            customer: job.createdBy || job.customer,
            status: 'Applied',
            appliedRole: targetRole,
            appliedDate: new Date()
        });

        // Determine if Daily Basis or Chef for Party job (admin assignment flow, no applicant notification to customer)
        const jobCat = (job.jobCategory || '').toLowerCase();
        const bType = (job.bookingType || '').toLowerCase();
        const jType = (job.jobType || '').toLowerCase();
        const jTitle = (job.title || '').toLowerCase();
        const isDailyOrParty = jobCat === 'daily' || jobCat === 'party' || 
                               bType === 'daily' || bType === 'party' || 
                               jType.includes('daily') || jType.includes('party') || 
                               jTitle.includes('daily') || jTitle.includes('party') ||
                               Boolean(job.partyRequirement && Object.keys(job.partyRequirement).length > 0);

        // Send push notification specifically to the user who posted the job ONLY if not daily/party
        let jobPosterId = job.createdBy;
        let jobPosterModel = job.creatorModel || 'User';

        if (!jobPosterId && job.customer) {
            const Customer = require('../models/Customer');
            const custDoc = await Customer.findById(job.customer);
            if (custDoc) {
                jobPosterId = custDoc.createdBy || custDoc._id;
                jobPosterModel = custDoc.creatorModel || 'User';
            }
        }

        if (jobPosterId && !isDailyOrParty) {
            const notificationController = require('./notificationController');
            notificationController.sendNotificationToUser({
                userId: jobPosterId,
                userModel: jobPosterModel,
                title: '📝 New Job Application',
                message: `${candidate.name || 'A candidate'} has applied for your job "${job.title || 'Job'}".`,
                type: 'application_status',
                relatedId: application._id,
                relatedModel: 'Application',
                actionUrl: '/applications'
            }).catch(err => console.error('Error sending job apply push notification:', err));
        }

        // Add to candidate's applications array (for backward compatibility)
        await Candidate.findByIdAndUpdate(
            candidate._id,
            { $push: { applications: { job: jobId, status: 'Applied', appliedDate: new Date() } } },
            { new: true }
        );

        res.status(201).json({ success: true, message: 'Applied successfully', application });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const resendJobNotification = async (req, res) => {
    try {
        const job = await Job.findById(req.params.id);
        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        const notificationController = require('./notificationController');
        const target = req.body?.target || req.query?.target || 'all';

        // Always broadcast job alert to Cooks
        const notifData = formatJobNotification(job);
        await notificationController.sendNotificationToRole({
            roleName: 'Cook',
            title: notifData.title,
            message: notifData.message,
            type: 'job_available',
            relatedId: job._id,
            relatedModel: 'Job',
            actionUrl: `/jobs/view/${job._id}`
        });

        // If target is customer or if payment is pending, also notify customer if available
        let customerNotified = false;
        if (target === 'customer' || target === 'all' || job.paymentStatus === 'pending' || job.status === 'hold') {
            const customerId = job.customer || (job.creatorModel !== 'Admin' ? job.createdBy : null);
            if (customerId) {
                await notificationController.sendNotificationToUser({
                    userId: customerId,
                    userModel: job.customer ? 'Customer' : 'User',
                    title: 'Booking Payment Reminder',
                    message: `Please complete the payment for your booking "${job.title}" to confirm your staff allocation.`,
                    type: 'job_status',
                    relatedId: job._id,
                    relatedModel: 'Job',
                    actionUrl: '/jobs'
                }).catch(err => console.error('Error sending customer notification in resend:', err.message));
                customerNotified = true;
            }
        }

        res.status(200).json({
            success: true,
            message: customerNotified 
                ? "Notification sent to cooks and payment reminder sent to customer" 
                : "Notification resent successfully to all cooks"
        });
    } catch (error) {
        console.error('resendJobNotification error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

const completePayment = async (req, res) => {
    try {
        const jobId = req.params.id;
        const job = await Job.findById(jobId);
        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        job.paymentStatus = 'paid';
        job.status = 'New';
        job.isActive = true;
        job.createdAt = new Date(); // Reset creation time to when it was actually paid/posted
        await job.save();

        // Ensure a success transaction is logged (especially for manual/offline admin approvals)
        const txnType = job.jobType === 'daily' ? 'daily_job_advance' : 'job_post_fee';
        const Transaction = require('../models/Transaction');
        const existingTxn = await Transaction.findOne({
            relatedJob: jobId,
            type: txnType,
            status: 'success'
        });

        if (!existingTxn) {
            const isCustomer = req.admin.constructor.modelName === 'Customer';
            const finalAmount = job.jobType === 'daily' ? (job.advanceAmount || 0) : (job.jobPostFee || 299);
            const txnData = {
                type: txnType,
                amount: finalAmount,
                status: 'success',
                relatedJob: jobId,
                razorpayOrderId: 'OFFLINE_' + Date.now(),
                razorpayPaymentId: 'MANUAL_' + Date.now(),
                description: job.jobType === 'daily' 
                    ? `Daily job 25% advance marked by: ${req.admin.name || 'Staff'}`
                    : `Job post fee marked by: ${req.admin.name || 'Staff'}`
            };
            if (isCustomer) {
                txnData.customer = req.admin._id;
            } else {
                txnData.user = req.admin._id;
            }
            await Transaction.create(txnData);
        }

        // Send push notification to all cooks now that payment is complete
        const notificationController = require('./notificationController');
        const notifData = formatJobNotification(job);
        notificationController.sendNotificationToRole({
            roleName: 'Cook',
            title: notifData.title,
            message: notifData.message,
            type: 'job_available',
            relatedId: job._id,
            relatedModel: 'Job',
            actionUrl: '/jobs'
        }).catch(err => console.error('Error sending job post push notification:', err));

        if (job.creatorModel === 'User') {
            const User = require('../models/User');
            const user = await User.findById(job.createdBy);
            if (user) {
                user.jobsPostedInCurrentPlan = (user.jobsPostedInCurrentPlan || 0) + 1;
                await user.save();
            }
        }

        res.status(200).json({
            success: true,
            message: "Payment completed and Job is now active",
            job
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Create commercial job requirement from Website
 * @route   POST /api/jobs/web-commercial-booking
 * @access  Public
 */
const createCommercialWebJob = async (req, res) => {
    try {
        const name = req.body.name || req.body.contactName || req.body.fullName || 'Customer';
        const rawPhone = req.body.phone || req.body.contactPhone || req.body.mobile || '';
        const email = req.body.email || req.body.contactEmail || '';
        const address = req.body.address || req.body.outletAddress || req.body.venueAddress || '';
        const city = req.body.city || 'Lucknow';
        const outletName = req.body.outletName || req.body.restaurantName || '';
        const familyMembers = req.body.familyMembers;
        const message = req.body.message || req.body.notes || '';
        const staffList = req.body.staffRequirements || req.body.commercialStaffList || req.body.domesticStaffList || req.body.staffList || [];
        const selectedPlan = req.body.selectedPlan;
        const rawPricing = req.body.pricing || req.body.billingSummary || {};
        const pricing = {
            staffCharges: rawPricing.staffCharges || rawPricing.staffChargesTotal || rawPricing.totalPrice || 0,
            gst: rawPricing.gst || 0,
            platformFee: rawPricing.platformFee || 0,
            total: rawPricing.total || rawPricing.totalAmount || rawPricing.totalPrice || 0,
            advance: rawPricing.advance || rawPricing.advancePayable || rawPricing.advanceAmount || rawPricing.advancePay || 0,
            duePay: rawPricing.duePay || rawPricing.dueAmount || ((rawPricing.total || rawPricing.totalPrice || 0) - (rawPricing.advance || rawPricing.advancePay || 0)),
            perDayPrice: rawPricing.perDayPrice || 0,
            numberOfDays: rawPricing.numberOfDays || 0
        };

        if (!rawPhone) {
            return res.status(400).json({ success: false, message: 'Phone number is required' });
        }

        const User = require('../models/User');
        const Customer = require('../models/Customer');
        const Role = require('../models/Role');
        const cleanedPhone = rawPhone.toString().trim();

        // 1. Find or create User with this phone number (check JWT auth token or userId first if available)
        let loggedInUserId = req.body.userId || req.body.createdBy || null;
        if (!loggedInUserId && req.headers && req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
            try {
                const jwt = require('jsonwebtoken');
                const token = req.headers.authorization.split(' ')[1];
                const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secretkey');
                if (decoded && (decoded.id || decoded._id)) {
                    loggedInUserId = decoded.id || decoded._id;
                }
            } catch (jwtErr) {}
        }

        let user = null;
        if (loggedInUserId) {
            user = await User.findById(loggedInUserId);
        }

        if (!user) {
            user = await User.findOne({
                $or: [
                    { phone: cleanedPhone },
                    { phone: `+91${cleanedPhone}` },
                    { phone: cleanedPhone.replace('+91', '') }
                ]
            });
        }

        let customerRole = await Role.findOne({ name: { $regex: /^customer$/i } });
        if (!customerRole) {
            customerRole = await Role.create({ name: 'Customer' });
        }

        if (!user) {
            user = await User.create({
                name: name,
                phone: cleanedPhone,
                email: email || '',
                address: address || '',
                outletName: outletName || '',
                propertyCategory: 'Hotel/Restaurant',
                status: 'Active',
                role: customerRole._id
            });
        } else {
            user.name = name || user.name;
            if (email) user.email = email;
            if (address) user.address = address;
            if (outletName) user.outletName = outletName;
            await user.save();
        }

        // 2. Find or create Customer in Admin Panel CRM
        let customer = await Customer.findOne({
            $or: [
                { contactPhone: cleanedPhone },
                { contactPhone: `+91${cleanedPhone}` },
                { contactPhone: cleanedPhone.replace('+91', '') }
            ]
        });

        if (!customer) {
            customer = await Customer.create({
                name: name,
                contactName: name,
                contactPhone: cleanedPhone,
                email: email || '',
                contactAddress: address || '',
                propertyCategory: 'Hotel/Restaurant',
                customerStatus: 'running',
                accountStatus: 'active',
                createdBy: user._id,
                creatorModel: 'User'
            });
        } else {
            customer.name = name || customer.name;
            if (email) customer.email = email;
            if (address) customer.contactAddress = address;
            await customer.save();
        }

        // Auto-assign random Lead Manager
        let assignedManagerId = '';
        try {
            const Admin = require('../models/Admin');
            const leadManagerRole = await Role.findOne({ name: { $regex: /lead manager/i } });
            if (leadManagerRole) {
                const leadManagers = await Admin.find({ role: leadManagerRole._id, status: 'Active' });
                if (leadManagers.length > 0) {
                    const randomManager = leadManagers[Math.floor(Math.random() * leadManagers.length)];
                    assignedManagerId = randomManager._id.toString();
                }
            }
        } catch (e) {
            console.error('Error auto-assigning lead manager for web booking:', e);
        }

        // Determine if this is a Party Chef booking
        // NOTE: eventDates alone is NOT enough — commercial forms may also send dates.
        // Only treat as party if explicitly flagged via bookingType/jobCategory/hiringType OR partyRequirement has content.
        const hasExplicitPartyFlag = 
                        req.body.bookingType === 'party' || 
                        req.body.jobCategory === 'party' || 
                        req.body.category === 'party' ||
                        req.body.hiringType === 'Chef for Party' || 
                        (req.body.hiringType && req.body.hiringType.toLowerCase().includes('party')) ||
                        (req.body.partyRequirement && typeof req.body.partyRequirement === 'object' && Object.keys(req.body.partyRequirement).length > 0);
        const isParty = hasExplicitPartyFlag;

        // Determine if this is a Daily Basis Staff booking
        const isDaily = !isParty && (
                        req.body.jobCategory === 'daily' || 
                        req.body.category === 'daily' || 
                        req.body.bookingType === 'daily' ||
                        req.body.hiringType === 'Daily Basis Staff' || 
                        (req.body.hiringType && req.body.hiringType.toLowerCase().includes('daily'))
        );

        // Determine if this is a Domestic Home Cook booking
        const isDomestic = !isParty && !isDaily && (
                        req.body.jobCategory === 'home' ||
                        req.body.jobCategory === 'domestic' ||
                        req.body.category === 'home' ||
                        req.body.category === 'domestic' ||
                        req.body.hiringPurpose === 'domestic' ||
                        req.body.hiringType === 'Domestic Home Cook' ||
                        (req.body.hiringType && req.body.hiringType.toLowerCase().includes('domestic')) ||
                        (req.body.hiringType && req.body.hiringType.toLowerCase().includes('home cook'))
        );

        // Determine category: 'hotel' | 'home' | 'daily' | 'party'
        let targetCategory = 'hotel';
        if (isParty) {
            targetCategory = 'party';
        } else if (isDaily) {
            targetCategory = 'daily';
        } else if (isDomestic) {
            targetCategory = 'home';
        } else {
            targetCategory = 'hotel';
        }

        const rawDates = req.body.eventDates || [];
        const rawAddons = req.body.addOns || req.body.addons || {};
        if (rawAddons && (rawAddons.waiterStaff === false || rawAddons.waiterStaff === 'false' || rawAddons.waiterStaff === 0 || rawAddons.waiterStaff === '0')) {
            rawAddons.waiterCount = 0;
            rawAddons.waiters = 0;
        }

        let computedGuests = Number(req.body.noOfGuests) || 0;
        if (!computedGuests && rawDates.length > 0) {
            rawDates.forEach(d => {
                (d.meals || []).forEach(m => {
                    const g = Number(m.guests || 0) || (Number(m.vegGuests || 0) + Number(m.nonVegGuests || 0));
                    computedGuests += g;
                });
            });
        }

        // Standardize partyRequirement from either web format or Flutter app format
        let partyRequirement = req.body.partyRequirement;
        if (!partyRequirement && isParty) {
            partyRequirement = {
                eventType: req.body.occasion || req.body.event || 'Party Event',
                guestCount: computedGuests || 30,
                datesCount: rawDates.length || 1,
                dates: rawDates.map(d => ({
                    date: d.date || '',
                    occasion: d.occasion || req.body.occasion || 'Party Event',
                    eventType: d.eventType || d.occasion || req.body.occasion || 'Party Event',
                    meals: (d.meals || []).map(m => {
                        const dishList = Array.isArray(m.selectedMenu) && m.selectedMenu.length > 0
                            ? m.selectedMenu
                            : (Array.isArray(m.dishes) ? m.dishes : (Array.isArray(m.menu) ? m.menu : []));
                        return {
                            mealType: m.mealType || m.name || 'Meal',
                            guests: m.guests || (Number(m.vegGuests || 0) + Number(m.nonVegGuests || 0)) || 0,
                            servingTime: m.servingTime || '',
                            foodPreference: m.foodPreference || '',
                            menuChoice: m.menuChoice || 'now',
                            categoryDishCounts: m.categoryDishCounts || {},
                            totalDishes: m.totalDishes || dishList.length || 0,
                            selectedCuisines: m.selectedCuisines || [],
                            selectedMenu: dishList,
                            dishes: dishList,
                            notes: m.notes || ''
                        };
                    })
                }))
            };
        } else if (partyRequirement && isParty && Array.isArray(partyRequirement.dates)) {
            partyRequirement.dates = partyRequirement.dates.map(d => ({
                ...d,
                meals: (d.meals || []).map(m => {
                    const dishList = Array.isArray(m.selectedMenu) && m.selectedMenu.length > 0
                        ? m.selectedMenu
                        : (Array.isArray(m.dishes) ? m.dishes : (Array.isArray(m.menu) ? m.menu : []));
                    return {
                        ...m,
                        selectedMenu: dishList,
                        dishes: dishList
                    };
                })
            }));
        }

        // Extract all selected dishes across all meals
        const allDishes = [];
        const sourceDates = (partyRequirement && partyRequirement.dates) ? partyRequirement.dates : rawDates;
        sourceDates.forEach(d => {
            (d.meals || []).forEach(m => {
                const list = m.selectedMenu || m.dishes || [];
                list.forEach(dish => {
                    const dishName = typeof dish === 'string' ? dish : (dish.name || dish.dishName || '');
                    if (dishName && !allDishes.includes(dishName)) {
                        allDishes.push(dishName);
                    }
                });
            });
        });
        const flattenedMenuDetails = req.body.menuDetails || allDishes.join(', ');
        if (partyRequirement) {
            partyRequirement.menuDetails = flattenedMenuDetails;
            partyRequirement.addOns = rawAddons;
            partyRequirement.addons = rawAddons;
            if (!partyRequirement.guestCount) {
                partyRequirement.guestCount = computedGuests || 30;
            }
        }

        // Resolve Event Date: Use explicit dateOfEvent or derive from staff requirements / event dates
        let resolvedDateOfEvent = req.body.dateOfEvent ? new Date(req.body.dateOfEvent) : undefined;
        let startDates = [];
        let endDates = [];
        if (req.body.startDate) startDates.push(req.body.startDate);
        if (req.body.endDate) endDates.push(req.body.endDate);

        if (staffList && staffList.length > 0) {
            startDates.push(...staffList.map(s => s.startDate).filter(Boolean));
            endDates.push(...staffList.map(s => s.endDate || s.startDate).filter(Boolean));
        }

        if (rawDates.length > 0) {
            const dateStrings = rawDates.map(d => d.date).filter(Boolean).sort();
            if (dateStrings.length > 0) {
                startDates.push(dateStrings[0]);
                endDates.push(dateStrings[dateStrings.length - 1]);
                if (!resolvedDateOfEvent) {
                    resolvedDateOfEvent = new Date(dateStrings[0]);
                }
            }
        }
        startDates = startDates.sort();
        endDates = endDates.sort();
        if (!resolvedDateOfEvent && startDates.length > 0) {
            resolvedDateOfEvent = new Date(startDates[0]);
        }

        // Resolve staff requirements (ONLY for Daily Basis & Party Chef so Domestic/Commercial never show as Daily Basis)
        let resolvedStaffRequirements = undefined;
        if ((isDaily || isParty) && staffList && staffList.length > 0) {
            resolvedStaffRequirements = staffList.map(s => {
                const days = Number(s.days || s.noOfDays || 1);
                const sDate = s.startDate || (startDates[0] || '');
                let eDate = s.endDate || sDate;
                if (!s.endDate && sDate && days > 1) {
                    try {
                        const d = new Date(sDate);
                        d.setDate(d.getDate() + (days - 1));
                        eDate = d.toISOString().split('T')[0];
                    } catch(e) {}
                }
                let rate = 0;
                if (s.ratePerDay !== undefined && s.ratePerDay !== null) {
                    const r = Number(String(s.ratePerDay).replace(/[^\d.]/g, ''));
                    if (!isNaN(r)) rate = r;
                } else if (isDaily && s.salary) {
                    const r = Number(String(s.salary).replace(/[^\d.]/g, ''));
                    if (!isNaN(r)) rate = r;
                }

                return {
                    role: s.role || s.category || s.staffCategory || 'Staff',
                    genderPref: s.genderPreference || s.genderPref || 'Any Gender',
                    count: Number(s.count || s.noOfStaff || 1) || 1,
                    ratePerDay: rate,
                    days: days || 1,
                    startDate: sDate,
                    endDate: eDate,
                    startTime: s.startTime || (s.timing ? s.timing.split('–')[0]?.trim() : ''),
                    endTime: s.endTime || (s.timing ? s.timing.split('–')[1]?.trim() : '')
                };
            });
        } else if (isParty) {
            const partyDaysCount = rawDates.length || 1;
            const sDate = startDates.length > 0 ? startDates[0] : (resolvedDateOfEvent ? resolvedDateOfEvent.toISOString().split('T')[0] : '');
            const eDate = endDates.length > 0 ? endDates[endDates.length - 1] : sDate;
            const chefFee = Number(pricing?.staffCharges || (1999 * partyDaysCount));
            resolvedStaffRequirements = [{
                role: 'Chef for Party',
                genderPref: 'Any Gender',
                count: 1,
                ratePerDay: Math.round(chefFee / partyDaysCount),
                days: partyDaysCount,
                startDate: sDate,
                endDate: eDate,
                startTime: 'Event Time',
                endTime: 'Completion'
            }];
        }

        // Resolve commercialStaffList for regular commercial & domestic bookings
        const resolvedCommercialStaffList = (!isDaily && !isParty && Array.isArray(staffList) && staffList.length > 0)
            ? staffList.map(s => ({
                serviceCategory: s.category || s.serviceCategory || (isDomestic ? 'Domestic Cook' : 'Commercial'),
                staffCategory: s.category || s.staffCategory || '',
                role: s.role || s.cookPreference || s.category || 'Cook',
                salaryRange: s.salary || s.salaryRange || req.body.salaryRange || 'Negotiable',
                salary: s.salary || s.salaryRange || '',
                count: Number(s.count || s.noOfStaff || s.vacancies || 1) || 1,
                noOfStaff: Number(s.count || s.noOfStaff || s.vacancies || 1) || 1,
                vacancies: Number(s.count || s.noOfStaff || s.vacancies || 1) || 1,
                facilities: s.accommodation || req.body.accommodation || '',
                joiningType: s.joiningTimeline || req.body.joiningType || '',
                allowedLeave: s.allowedLeave || req.body.allowedLeave || ''
            }))
            : [];

        // 3. Create Jobs: Exactly ONE job containing all staff requirements
        const items = [(staffList && staffList.length > 0) ? staffList[0] : {
            category: isParty ? 'Chef for Party' : 'Chef',
            count: 1,
            salary: 25000,
            food: 'Available',
            accommodation: 'Available'
        }];

        const createdJobs = [];

        for (let i = 0; i < items.length; i++) {
            const item = items[i];

            let nextNumber = 1;
            const highestJob = await Job.findOne({ jobCode: { $regex: /^ZOMO\d+$/ } }).sort({ createdAt: -1 });
            if (highestJob && highestJob.jobCode) {
                const num = parseInt(highestJob.jobCode.replace('ZOMO', ''), 10);
                if (!isNaN(num)) nextNumber = num + 1;
            } else {
                nextNumber = (await Job.countDocuments()) + 1;
            }
            let jobCode = `ZOMO${nextNumber}`;
            while (await Job.exists({ jobCode })) {
                nextNumber++;
                jobCode = `ZOMO${nextNumber}`;
            }

            const occasionName = req.body.occasion || req.body.event || partyRequirement?.eventType || '';
            const isGenericOccasion = !occasionName || ['party / event', 'event', 'party'].includes(occasionName.toLowerCase());
            const rolesListSummary = (staffList && staffList.length > 0)
                ? staffList.map(s => `${s.role || s.category || 'Staff'} × ${s.count || 1}`).join(', ')
                : '';

            const defaultTitle = isParty
                ? (!isGenericOccasion ? `${occasionName} - Chef for Party` : `Chef for Party Booking for ${name} (${partyRequirement?.datesCount || 1} Day Event)`)
                : (targetCategory === 'daily'
                    ? (req.body.title || (rolesListSummary ? `Daily Staff Requirement (${rolesListSummary})` : `Daily Staff Requirement at ${outletName || name}`))
                    : (targetCategory === 'home' 
                        ? `${item.category || 'Home Cook'} Required at ${outletName || name}`
                        : `${item.category || 'Hospitality Staff'} Required at ${outletName || name}`));

            const jobTitle = req.body.title || defaultTitle;
            const partyDetailsDesc = isParty && partyRequirement
                ? `Party Details: Dates Count: ${partyRequirement.datesCount || 1}, City: ${req.body.city || city || address}, Amount: ₹${pricing?.total || pricing?.advance || 0}. Payment: ${partyRequirement.paymentMethod || 'Online'}`
                : '';
            const jobDesc = isParty
                ? (message ? `Special Notes: ${message}` : `Chef for Party requirement at ${address || city || 'Lucknow'}.`)
                : (targetCategory === 'daily'
                    ? `Daily Staff requirement (${rolesListSummary || 'Staff'}). Location: ${address || 'Lucknow'}.${message ? ` Notes: ${message}` : ''}`
                    : `Hiring ${item.count || 1} ${item.category || 'Staff'}. Salary ₹${item.salary || 'Negotiable'}. Food: ${item.food || 'Available'}, Accommodation: ${item.accommodation || 'Not Required'}. Plan: ${selectedPlan?.name || 'Basic'}. Location: ${address || 'On Request'}.${message ? ` Notes: ${message}` : ''}`);

            const salaryRangeValue = (() => {
                const total = pricing?.total || pricing?.totalAmount || 0;
                const adv = pricing?.advance || pricing?.advanceAmount || (total > 0 ? Math.round(total * 0.25) : 0);
                const remaining = pricing?.duePay || (total > 0 ? (total - adv) : (adv > 0 ? Math.round(adv * 3) : Math.round((pricing?.staffCharges || 1999) * 0.75)));

                if (isParty) {
                    return `₹${remaining}`;
                }
                if (targetCategory === 'daily') {
                    if (staffList && staffList.length > 0) {
                        const rates = staffList.map(s => Number(s.ratePerDay || s.rate || s.salary || 0)).filter(r => r > 0).map(r => Math.round(r * 0.75));
                        if (rates.length > 0) {
                            const minR = Math.min(...rates);
                            const maxR = Math.max(...rates);
                            return minR === maxR ? `₹${minR}/day` : `₹${minR} - ₹${maxR}/day`;
                        }
                    }
                    if (remaining > 0) return `₹${remaining}`;
                }
                const rawSal = item.salary || item.salaryRange || req.body.salaryRange || '';
                if (rawSal) {
                    const strSal = String(rawSal).trim();
                    if (strSal.startsWith('₹') || /^above/i.test(strSal)) {
                        return strSal;
                    }
                    return `₹${strSal}${targetCategory === 'daily' || /\/month|\/day/i.test(strSal) ? '' : '/month'}`;
                }
                const prefStr = String(item.cookPreference || req.body.cookPreference || '').toLowerCase();
                if (prefStr.includes('basic')) return '₹14,000 - ₹18,000/month';
                if (prefStr.includes('standard')) return '₹18,000 - ₹25,000/month';
                if (prefStr.includes('premium')) return 'Above ₹25,000/month';
                return targetCategory === 'daily' ? 'Fixed Charges / Day' : '₹18,000 - ₹25,000/month';
            })();

            const isAdvancePaid = req.body.paymentStatus === 'paid' || req.body.paymentStatus === 'advance_paid';
            const requiresAdvance = (pricing?.advance && pricing.advance > 0) || isParty || targetCategory === 'daily';
            const isPaymentPending = !isAdvancePaid && requiresAdvance;

            let jobLat = (req.body.latitude !== undefined && req.body.latitude !== null && !isNaN(req.body.latitude)) ? parseFloat(req.body.latitude) : undefined;
            let jobLng = (req.body.longitude !== undefined && req.body.longitude !== null && !isNaN(req.body.longitude)) ? parseFloat(req.body.longitude) : undefined;

            const newJob = await Job.create({
                jobCategory: isParty ? 'party' : targetCategory,
                jobCode,
                title: jobTitle,
                customer: customer._id,
                propertyCategory: isParty ? 'Event/Party' : (targetCategory === 'daily' ? 'Event/Party' : (targetCategory === 'home' ? 'Residence/Home' : 'Hotel/Restaurant')),
                state: 'India',
                city: req.body.city || city || 'Lucknow',
                address: address || '',
                venueAddress: req.body.venueAddress || address || '',
                latitude: jobLat,
                longitude: jobLng,
                email: email || (customer && customer.email) || (user && user.email) || '',
                outletName: outletName || '',
                hiringPurpose: req.body.hiringPurpose ? req.body.hiringPurpose.toLowerCase() : (targetCategory === 'home' ? 'domestic' : (targetCategory === 'hotel' ? 'commercial' : ((req.body.bookingType || '').toLowerCase() === 'commercial' ? 'commercial' : 'domestic'))),
                bookingType: isParty ? 'party' : (['regular', 'daily'].includes((req.body.bookingType || '').toLowerCase()) ? req.body.bookingType.toLowerCase() : (targetCategory === 'daily' ? 'daily' : 'regular')),
                overview: jobDesc,
                responsibilities: `Work as ${item.category || item.role || (isParty ? 'Chef for Party' : 'Staff')} for ${name}.`,
                requirements: `Qualified and verified ${item.category || item.role || (isParty ? 'Party Chef' : 'Candidate')}.`,
                jobType: isParty ? 'Party Event' : (targetCategory === 'daily' ? 'Daily Pay' : 'Full Time'),
                jobPosition: isParty ? 'Chef for Party' : (item.category || item.role || 'Chef'),
                salaryRange: salaryRangeValue,
                packageOrGuestOrVacancy: isParty ? `${computedGuests || 30} Guests` : `${staffList.reduce((sum, s) => sum + (Number(s.count || s.noOfStaff || s.vacancies || 1) || 1), 0) || item.count || 1} Staff`,
                event: req.body.occasion || req.body.event || (isParty ? 'Party / Event' : undefined),
                noOfGuests: (computedGuests > 0 ? String(computedGuests) : (req.body.noOfGuests ? String(req.body.noOfGuests) : undefined)),
                staffRequirements: resolvedStaffRequirements,
                commercialStaffList: resolvedCommercialStaffList,
                eventDays: (req.body.eventDates && req.body.eventDates.length > 0) ? req.body.eventDates : (partyRequirement?.dates || rawDates),
                partyRequirement: partyRequirement || undefined,
                addOns: rawAddons,
                addons: rawAddons,
                appliedCoupon: req.body.appliedCoupon || '',
                menuDetails: flattenedMenuDetails,
                pricing: pricing || undefined,
                dateOfEvent: resolvedDateOfEvent,
                startDate: req.body.startDate || (startDates.length > 0 ? startDates[0] : (resolvedDateOfEvent ? resolvedDateOfEvent.toISOString().split('T')[0] : undefined)),
                endDate: req.body.endDate || (endDates.length > 0 ? endDates[endDates.length - 1] : undefined),
                foodPreference: req.body.foodPreference || (rawDates[0]?.meals[0]?.foodPreference) || item.food || 'Available',
                status: isPaymentPending ? 'Hold' : 'New',
                isActive: !isPaymentPending,
                createdBy: user._id,
                creatorModel: 'User',
                paymentStatus: isAdvancePaid ? 'paid' : (isPaymentPending ? 'pending' : (req.body.paymentStatus || 'free')),
                advanceAmount: pricing?.advance || pricing?.advanceAmount || 0,
                totalAmount: pricing?.total || pricing?.totalAmount || 0,
                leadManager: assignedManagerId,
                source: req.body.source || (req.headers.authorization ? 'app' : 'web')
            });

            createdJobs.push(newJob);
        }

        // Create Cashfree Order for Advance Payment if advance > 0
        let paymentSessionId = null;
        let orderId = null;
        if (pricing && pricing.advance && pricing.advance > 0) {
            try {
                const cfEnvRaw = (process.env.CASHFREE_ENV || 'PRODUCTION').toUpperCase();
                const isProd = cfEnvRaw === 'PROD' || cfEnvRaw === 'PRODUCTION';
                const getCashfreeBaseUrl = () => {
                    return isProd ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
                };
                const cfHeaders = {
                    'Content-Type': 'application/json',
                    'x-api-version': process.env.CASHFREE_API_VERSION || '2023-08-01',
                    'x-client-id': process.env.CASHFREE_APP_ID || '182270724446849f01322008e4072281',
                    'x-client-secret': process.env.CASHFREE_SECRET_KEY || '08a4432d47c63df7a8e0b26615ab303d96336ad1',
                };

                orderId = `order_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
                const orderPayload = {
                    order_id: orderId,
                    order_amount: Number(pricing.advance),
                    order_currency: 'INR',
                    customer_details: {
                        customer_id: user._id.toString(),
                        customer_name: name,
                        customer_phone: cleanedPhone.slice(-10),
                        customer_email: user.email || 'customer@zomocook.in'
                    },
                    order_meta: {
                        return_url: `${process.env.BASE_URL || 'https://api.zomocook.in'}/api/payments/verify?order_id={order_id}`
                    },
                    order_note: `Web Quick Hiring (${Number(pricing.duePay || 0) > 0 ? '50% Advance' : 'Full Payment'} - Plan: ${selectedPlan?.name || 'Custom Package'})`
                };

                const cfRes = await fetch(`${getCashfreeBaseUrl()}/orders`, {
                    method: 'POST',
                    headers: cfHeaders,
                    body: JSON.stringify(orderPayload)
                });
                const cfData = await cfRes.json();
                if (cfData.payment_session_id) {
                    paymentSessionId = cfData.payment_session_id;

                    const Transaction = require('../models/Transaction');
                    await Transaction.create({
                        type: 'job_post_fee',
                        amount: Number(pricing.advance),
                        status: 'pending',
                        gateway: 'cashfree',
                        orderId: cfData.order_id,
                        paymentSessionId: cfData.payment_session_id,
                        user: user._id,
                        customer: customer._id,
                        relatedJob: createdJobs[0]?._id,
                        description: Number(pricing.duePay || 0) > 0
                            ? `Quick Hiring 50% Advance (Web)`
                            : `Quick Hiring Full Payment (Web)`
                    });
                }
            } catch (payErr) {
                console.error('Cashfree order generation error for web booking:', payErr);
            }
        }

        const currentCfEnv = ((process.env.CASHFREE_ENV || 'PRODUCTION').toUpperCase() === 'PROD' || (process.env.CASHFREE_ENV || 'PRODUCTION').toUpperCase() === 'PRODUCTION') ? 'PRODUCTION' : 'SANDBOX';

        res.status(201).json({
            success: true,
            message: 'Commercial requirement posted successfully through backend API',
            userId: user._id,
            customerId: customer._id,
            jobs: createdJobs,
            paymentSessionId,
            orderId,
            advanceAmount: pricing?.advance || 0,
            environment: currentCfEnv
        });

    } catch (error) {
        console.error('Error in createCommercialWebJob:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── OTP-Based Job Lifecycle APIs ────────────────────────────────────────────

/**
 * @desc    Admin assigns staff to a daily/party job — generates startOtp for cook
 * @route   POST /api/jobs/:id/assign-staff
 * @access  Private (Admin)
 */
const assignStaffToJob = async (req, res) => {
    try {
        const job = await Job.findById(req.params.id);
        if (!job) return res.status(404).json({ success: false, message: 'Job not found' });

        const { candidateId, name, role, phone, experience } = req.body;
        if (!candidateId || !name) {
            return res.status(400).json({ success: false, message: 'candidateId and name are required' });
        }

        // Generate 6-digit OTP for starting the job
        const startOtp = Math.floor(100000 + Math.random() * 900000).toString();
        // Generate 6-digit OTP for completing the job (customer gets this)
        const endOtp = Math.floor(100000 + Math.random() * 900000).toString();

        // Check if already assigned
        const existing = job.assignedStaff.find(s => s.candidate?.toString() === candidateId);
        if (existing) {
            return res.status(400).json({ success: false, message: 'This candidate is already assigned to this job' });
        }

        // Fetch candidate rating and reviews
        let candRating = 5.0;
        let candTotalReviews = 0;
        try {
            const candDoc = await Candidate.findById(candidateId).select('rating totalReviews');
            if (candDoc) {
                candRating = candDoc.rating || 5.0;
                candTotalReviews = candDoc.totalReviews || 0;
            }
        } catch(e) {}

        job.assignedStaff.push({
            candidate: candidateId,
            name,
            role: role || 'Staff',
            phone: phone || '',
            experience: experience || '',
            rating: candRating,
            totalReviews: candTotalReviews,
            startOtp,
            endOtp,
            status: 'Assigned'
        });

        job.status = 'Assigned';

        // Store job-level startOtp & endOtp for customer to share with cook
        if (!job.startOtp) job.startOtp = startOtp;
        if (!job.endOtp) job.endOtp = endOtp;

        await job.save();

        // Sync or create Application document with status 'Assigned' so it appears in Cook's bookings
        try {
            const Application = require('../models/Application');
            let appDoc = await Application.findOne({ job: job._id, candidate: candidateId });
            if (appDoc) {
                appDoc.status = 'Assigned';
                if (role) appDoc.appliedRole = role;
                await appDoc.save();
            } else {
                appDoc = await Application.create({
                    job: job._id,
                    candidate: candidateId,
                    customer: job.customer || job.createdBy,
                    status: 'Assigned',
                    appliedRole: role || 'Staff',
                    appliedDate: new Date()
                });
            }
            try {
                const Candidate = require('../models/Candidate');
                await Candidate.updateOne(
                    { _id: candidateId, 'applications.job': job._id },
                    { $set: { 'applications.$.status': 'Assigned' } }
                );
            } catch (_) {}
        } catch (appErr) {
            console.error('Application sync error in assignStaffToJob:', appErr.message);
        }

        // Send notifications
        try {
            const notificationController = require('./notificationController');
            // 1. Notify cook
            await notificationController.sendNotificationToUser({
                userId: candidateId,
                userModel: 'Candidate',
                title: '🔔 New Booking Assigned to You!',
                message: 'Great news! You have been assigned to a new booking through Zomocook. Open the app to view the booking details, date, time, location, and service requirements.',
                type: 'job_assigned',
                relatedId: job._id,
                relatedModel: 'Job',
                actionUrl: '/bookings',
                phone: phone
            });

            // 2. Also notify customer about assignment
            let custUserId = job.createdBy;
            let custUserModel = job.creatorModel || 'User';
            let custPhone = job.contactPhone || job.phone;
            if (job.customer) {
                const Customer = require('../models/Customer');
                const custDoc = await Customer.findById(job.customer);
                if (custDoc) {
                    custUserId = custDoc.createdBy || custDoc._id || custUserId;
                    custUserModel = custDoc.createdBy ? 'User' : 'Customer';
                    custPhone = custDoc.contactPhone || custDoc.phone || custPhone;
                }
            }
            if (custUserId || custPhone) {
                await notificationController.sendNotificationToUser({
                    userId: custUserId,
                    userModel: custUserModel,
                    title: 'Zomocook Partner Assigned! 👨‍🍳',
                    message: 'Great news! A Zomocook Partner has been assigned to your booking. Open the app to view the details.',
                    type: 'job_assigned',
                    relatedId: job._id,
                    relatedModel: 'Job',
                    actionUrl: '/bookings',
                    phone: custPhone
                });
            }
        } catch (notifErr) {
            console.error('Notification error in assignStaffToJob:', notifErr.message);
        }

        res.status(200).json({
            success: true,
            message: 'Staff assigned successfully',
            assignedStaff: job.assignedStaff,
            startOtp,
            endOtp
        });
    } catch (error) {
        console.error('Error in assignStaffToJob:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Cook enters startOtp to mark job as Started
 * @route   POST /api/jobs/:id/start-job
 * @access  Private (Cook/Candidate)
 */
const startJobWithOtp = async (req, res) => {
    try {
        const { otp, candidateId } = req.body;
        if (!otp) return res.status(400).json({ success: false, message: 'OTP is required' });

        const enteredOtp = otp.toString().trim();
        const job = await Job.findById(req.params.id);
        if (!job) return res.status(404).json({ success: false, message: 'Job not found' });

        // Collect possible candidate IDs (candidateId from body, req.user._id, req.admin._id)
        const possibleCandIds = [];
        if (candidateId) possibleCandIds.push(candidateId.toString());
        if (req.user?._id) possibleCandIds.push(req.user._id.toString());
        if (req.admin?._id) possibleCandIds.push(req.admin._id.toString());

        try {
            const Candidate = require('../models/Candidate');
            const cDocs = await Candidate.find({
                $or: [
                    { _id: { $in: possibleCandIds.filter(id => id.match(/^[0-9a-fA-F]{24}$/)) } },
                    { createdBy: { $in: possibleCandIds.filter(id => id.match(/^[0-9a-fA-F]{24}$/)) } }
                ]
            }).select('_id createdBy');
            cDocs.forEach(c => {
                possibleCandIds.push(c._id.toString());
                if (c.createdBy) possibleCandIds.push(c.createdBy.toString());
            });
        } catch (_) {}

        // Find the assigned staff entry for this candidate and OTP (accept startOtp, or endOtp as fallback)
        let staffEntry = job.assignedStaff.find(s => {
            const candMatch = possibleCandIds.length > 0
                ? possibleCandIds.includes(s.candidate?.toString())
                : true;
            const otpMatch = (s.startOtp?.toString().trim() === enteredOtp) || (s.endOtp?.toString().trim() === enteredOtp);
            return candMatch && otpMatch && (s.status === 'Assigned' || !s.status);
        });

        // Fallback: match by OTP among assigned staff
        if (!staffEntry) {
            staffEntry = job.assignedStaff.find(s => 
                ((s.startOtp?.toString().trim() === enteredOtp) || (s.endOtp?.toString().trim() === enteredOtp)) &&
                (s.status === 'Assigned' || !s.status)
            );
        }

        // Job-level fallback
        if (!staffEntry && (
            (job.startOtp && job.startOtp.toString().trim() === enteredOtp) ||
            (job.endOtp && job.endOtp.toString().trim() === enteredOtp)
        )) {
            staffEntry = job.assignedStaff.find(s => s.status === 'Assigned') || job.assignedStaff[0];
        }

        if (!staffEntry) {
            return res.status(400).json({ success: false, message: 'Invalid OTP. Please enter the correct OTP.' });
        }

        staffEntry.status = 'Started';
        staffEntry.startedAt = new Date();

        // Check if all staff have started
        const allStarted = job.assignedStaff.every(s => s.status === 'Started' || s.status === 'Completed');
        if (allStarted || job.assignedStaff.length === 1) {
            job.status = 'In Progress';
            job.jobStartedAt = new Date();
        }

        await job.save();

        // Update Application status to Started
        try {
            const Application = require('../models/Application');
            await Application.updateMany(
                {
                    job: job._id,
                    $or: [
                        { candidate: staffEntry.candidate },
                        { candidate: { $in: possibleCandIds.filter(id => id.match(/^[0-9a-fA-F]{24}$/)) } }
                    ]
                },
                { status: 'Started' }
            );
        } catch (appErr) {
            console.error('Application status update error on start:', appErr.message);
        }

        // Notify customer that job has started
        try {
            const notificationController = require('./notificationController');
            let custUserId = job.createdBy;
            let custUserModel = job.creatorModel || 'User';
            if (job.customer) {
                const Customer = require('../models/Customer');
                const custDoc = await Customer.findById(job.customer);
                if (custDoc) {
                    custUserId = custDoc.createdBy || custDoc._id;
                    custUserModel = custDoc.creatorModel || 'User';
                }
            }
            if (custUserId) {
                await notificationController.sendNotificationToUser({
                    userId: custUserId,
                    userModel: custUserModel,
                    title: '🚀 Job Started!',
                    message: `${staffEntry.name} has started working on "${job.title}". End OTP: ${staffEntry.endOtp}`,
                    type: 'job_started',
                    relatedId: job._id,
                    relatedModel: 'Job',
                    actionUrl: '/bookings'
                }).catch(() => {});
            }
        } catch (e) { console.error('Notify error:', e.message); }

        res.status(200).json({
            success: true,
            message: 'Job started successfully',
            jobStatus: job.status,
            startedAt: staffEntry.startedAt,
            endOtp: staffEntry.endOtp
        });
    } catch (error) {
        console.error('Error in startJobWithOtp:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Cook enters endOtp (given by customer) to mark job as Completed
 * @route   POST /api/jobs/:id/complete-job
 * @access  Private (Cook/Candidate)
 */
const completeJobWithOtp = async (req, res) => {
    try {
        const { otp, candidateId } = req.body;
        if (!otp) return res.status(400).json({ success: false, message: 'OTP is required' });

        const enteredOtp = otp.toString().trim();
        const job = await Job.findById(req.params.id);
        if (!job) return res.status(404).json({ success: false, message: 'Job not found' });

        // Collect possible candidate IDs
        const possibleCandIds = [];
        if (candidateId) possibleCandIds.push(candidateId.toString());
        if (req.user?._id) possibleCandIds.push(req.user._id.toString());
        if (req.admin?._id) possibleCandIds.push(req.admin._id.toString());

        try {
            const Candidate = require('../models/Candidate');
            const cDocs = await Candidate.find({
                $or: [
                    { _id: { $in: possibleCandIds.filter(id => id.match(/^[0-9a-fA-F]{24}$/)) } },
                    { createdBy: { $in: possibleCandIds.filter(id => id.match(/^[0-9a-fA-F]{24}$/)) } }
                ]
            }).select('_id createdBy');
            cDocs.forEach(c => {
                possibleCandIds.push(c._id.toString());
                if (c.createdBy) possibleCandIds.push(c.createdBy.toString());
            });
        } catch (_) {}

        // Find the staff entry by candidate and endOtp
        let staffEntry = job.assignedStaff.find(s => {
            const candMatch = possibleCandIds.length > 0
                ? possibleCandIds.includes(s.candidate?.toString())
                : true;
            const otpMatch = s.endOtp?.toString().trim() === enteredOtp;
            const notDone = s.status !== 'Completed' && s.status !== 'Cancelled';
            return candMatch && otpMatch && notDone;
        });

        // Fallback 1: match by endOtp among uncompleted staff
        if (!staffEntry) {
            staffEntry = job.assignedStaff.find(s => 
                s.endOtp?.toString().trim() === enteredOtp && s.status !== 'Completed' && s.status !== 'Cancelled'
            );
        }

        // Fallback 2: match by candidate among uncompleted staff
        if (!staffEntry && possibleCandIds.length > 0) {
            staffEntry = job.assignedStaff.find(s =>
                possibleCandIds.includes(s.candidate?.toString()) &&
                (s.endOtp?.toString().trim() === enteredOtp || job.endOtp?.toString().trim() === enteredOtp) &&
                s.status !== 'Completed'
            );
        }

        // Job-level fallback
        if (!staffEntry && job.endOtp && job.endOtp.toString().trim() === enteredOtp) {
            staffEntry = job.assignedStaff.find(s => s.status !== 'Completed') || job.assignedStaff[0];
        }

        if (!staffEntry) {
            return res.status(400).json({ success: false, message: 'Invalid OTP or job has not been started yet' });
        }

        staffEntry.status = 'Completed';
        staffEntry.completedAt = new Date();

        // Check if all staff completed: Only mark entire job Completed when ALL assigned staff have completed
        const allCompleted = job.assignedStaff.length > 0 && job.assignedStaff.every(s => s.status === 'Completed' || s.status === 'Cancelled');
        if (allCompleted) {
            job.status = 'Completed';
            job.isActive = false;
            job.jobCompletedAt = new Date();
        } else {
            // Keep job active and in progress so remaining staff can complete and customer sees their OTP
            job.status = 'Started';
            job.isActive = true;
        }

        // If cook indicated payment received during completion
        if (req.body.paymentReceived === true || req.body.paymentReceived === 'yes' || req.body.paymentMode) {
            job.isRemainingPaid = true;
            job.remainingPaid = true;
            job.remainingPaymentMethod = req.body.paymentMode || 'cash';
            job.remainingPaidAt = new Date();
            job.paymentStatus = 'paid';
            if (!job.pricing) job.pricing = {};
            if (typeof job.pricing === 'object') {
                job.pricing.isRemainingPaid = true;
                job.pricing.remainingPaid = true;
                job.pricing.duePaid = true;
                job.pricing.dueAmount = 0;
                job.pricing.duePay = 0;
            }
            job.markModified('pricing');
        }

        await job.save();

        // Update Application status to Completed
        try {
            const Application = require('../models/Application');
            await Application.updateMany(
                {
                    job: job._id,
                    $or: [
                        { candidate: staffEntry.candidate },
                        { candidate: { $in: possibleCandIds.filter(id => id.match(/^[0-9a-fA-F]{24}$/)) } }
                    ]
                },
                { status: 'Completed' }
            );
        } catch (appErr) {
            console.error('Application status update error on complete:', appErr.message);
        }

        // Notify customer about completion
        try {
            const notificationController = require('./notificationController');
            let custUserId = job.createdBy;
            let custUserModel = job.creatorModel || 'User';
            if (job.customer) {
                const Customer = require('../models/Customer');
                const custDoc = await Customer.findById(job.customer);
                if (custDoc) {
                    custUserId = custDoc.createdBy || custDoc._id;
                    custUserModel = custDoc.creatorModel || 'User';
                }
            }
            if (custUserId) {
                await notificationController.sendNotificationToUser({
                    userId: custUserId,
                    userModel: custUserModel,
                    title: '✅ Job Completed!',
                    message: `${staffEntry.name} has completed the job "${job.title}". Thank you for using ZomoCook!`,
                    type: 'job_completed',
                    relatedId: job._id,
                    relatedModel: 'Job',
                    actionUrl: '/bookings'
                }).catch(() => {});
            }
        } catch (e) { console.error('Notify error:', e.message); }

        res.status(200).json({
            success: true,
            message: 'Job completed successfully',
            jobStatus: job.status,
            completedAt: staffEntry.completedAt
        });
    } catch (error) {
        console.error('Error in completeJobWithOtp:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Get assigned staff list for a job (cook can also fetch own assignment)
 * @route   GET /api/jobs/:id/assigned-staff
 * @access  Private
 */
const getAssignedStaff = async (req, res) => {
    try {
        const job = await Job.findById(req.params.id)
            .populate('assignedStaff.candidate', 'name phone profilePhoto experience')
            .populate('customer', 'name outletName phone');

        if (!job) return res.status(404).json({ success: false, message: 'Job not found' });

        res.status(200).json({
            success: true,
            job: {
                _id: job._id,
                title: job.title,
                status: job.status,
                city: job.city,
                jobStartedAt: job.jobStartedAt,
                jobCompletedAt: job.jobCompletedAt,
                startDate: job.startDate,
                staffRequirements: job.staffRequirements,
                partyRequirement: job.partyRequirement,
                jobCategory: job.jobCategory,
                customer: job.customer
            },
            assignedStaff: job.assignedStaff
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Complete remaining payment for a job (online or manual/cash)
 * @route   POST /api/jobs/:id/pay-remaining
 * @access  Private
 */
const completeRemainingPayment = async (req, res) => {
    try {
        const jobId = req.params.id;
        const job = await Job.findById(jobId);
        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        const paymentMethod = req.body.paymentMethod || 'online';
        const amount = Number(req.body.amount) || (job.pricing?.dueAmount || job.pricing?.duePay || 0);

        job.isRemainingPaid = true;
        job.remainingPaid = true;
        job.remainingPaymentMethod = paymentMethod;
        job.remainingPaidAt = new Date();
        job.paymentStatus = 'paid';
        if (job.status === 'Assigned' || job.status === 'Started' || job.status === 'In Progress' || job.status === 'Closed') {
            job.status = 'Completed';
        }

        if (!job.pricing) job.pricing = {};
        if (typeof job.pricing === 'object') {
            job.pricing.isRemainingPaid = true;
            job.pricing.remainingPaid = true;
            job.pricing.duePaid = true;
            job.pricing.dueAmount = 0;
            job.pricing.duePay = 0;
        }
        job.markModified('pricing');

        if (job.assignedStaff && job.assignedStaff.length > 0) {
            job.assignedStaff.forEach(s => {
                if (s.status !== 'Cancelled') {
                    s.status = 'Completed';
                    if (!s.completedAt) s.completedAt = new Date();
                }
            });
        }
        await job.save();

        try {
            const Application = require('../models/Application');
            await Application.updateMany({ job: job._id }, { status: 'Completed' });
        } catch (_) {}

        // Create transaction log
        try {
            const Transaction = require('../models/Transaction');
            const adminUser = req.admin || req.user;
            const isCustomer = adminUser && adminUser.constructor && adminUser.constructor.modelName === 'Customer';
            const txnData = {
                type: 'daily_job_remaining',
                amount: amount > 0 ? amount : 0,
                status: 'success',
                relatedJob: jobId,
                razorpayOrderId: req.body.orderId || ('REMAINING_' + Date.now()),
                razorpayPaymentId: req.body.paymentId || ('PAY_' + Date.now()),
                description: `Remaining payment (${paymentMethod}) marked for: ${job.title}`
            };
            if (isCustomer) {
                txnData.customer = adminUser._id;
            } else if (adminUser) {
                txnData.user = adminUser._id;
            }
            await Transaction.create(txnData);
        } catch (txnErr) {
            console.error('Error logging remaining payment transaction:', txnErr.message);
        }

        res.status(200).json({
            success: true,
            message: 'Remaining payment completed successfully',
            job
        });
    } catch (error) {
        console.error('completeRemainingPayment error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Send custom payment reminder notification (WhatsApp / Email / App Push)
 * @route   POST /api/jobs/:id/send-payment-reminder
 * @access  Private (Admin)
 */
const sendPaymentReminder = async (req, res) => {
    try {
        const job = await Job.findById(req.params.id).populate('customer').catch(() => null);
        const {
            customerName = 'Customer',
            phone = '',
            email = '',
            totalAmount = '',
            advanceAmount = '',
            remainingAmount = '',
            paymentLink = '',
            message = '',
            sendWhatsApp = true,
            sendEmail = false,
            sendPush = true,
        } = req.body || {};

        const results = {
            whatsapp: { attempted: false, success: false, detail: '' },
            email: { attempted: false, success: false, detail: '' },
            push: { attempted: false, success: false, detail: '' },
        };

        const cleanedPhone = String(phone || job?.customer?.contactPhone || job?.contactPhone || '')
            .replace(/\D/g, '')
            .slice(-10);

        // 1. WhatsApp via Omixo
        if (sendWhatsApp && cleanedPhone.length === 10 && message) {
            results.whatsapp.attempted = true;
            try {
                const omixoKey = process.env.OMIXO_API_KEY || 'cpaas_Z9cv73liQZ4CMrvRV8b0C8ZyxNkT1d8hPhTGF5aG7q6U9mr5';
                const omixoUrl = process.env.OMIXO_API_URL || 'https://api.omixo.ai/api/v1/messages/send';
                const waRes = await fetch(omixoUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-API-Key': omixoKey,
                    },
                    body: JSON.stringify({
                        to: `91${cleanedPhone}`,
                        type: 'text',
                        text: message,
                    }),
                });
                const waData = await waRes.json().catch(() => ({}));
                results.whatsapp.success = waRes.ok;
                results.whatsapp.detail = waData.message || (waRes.ok ? 'Sent via Omixo' : `Status ${waRes.status}`);
            } catch (waErr) {
                results.whatsapp.detail = waErr.message;
            }
        }

        // 2. Email via SMTP if email provided
        const targetEmail = String(email || job?.customer?.email || job?.contactEmail || '').trim();
        if (sendEmail && targetEmail && targetEmail.includes('@') && !targetEmail.endsWith('@zomocook.in')) {
            results.email.attempted = true;
            try {
                const nodemailer = require('nodemailer');
                const transporter = nodemailer.createTransport({
                    host: process.env.SMTP_HOST || 'smtp.hostinger.com',
                    port: Number(process.env.SMTP_PORT) || 465,
                    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : true,
                    auth: {
                        user: process.env.SMTP_USER || 'support@zomocook.com',
                        pass: process.env.SMTP_PASS || 'Support147@#',
                    },
                });
                const bannerUrl = 'https://www.zomocook.com/images/chef-selected-banner.jpg';
                await transporter.sendMail({
                    from: `"ZomoCook" <${process.env.SMTP_USER || 'support@zomocook.com'}>`,
                    to: targetEmail,
                    subject: `Congratulations ${customerName}! Complete Your Remaining Payment | Zomocook`,
                    html: `
                      <div style="font-family:Arial,sans-serif;background:#f4f7fb;padding:20px">
                        <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0">
                          <img src="${bannerUrl}" alt="Congratulations - You Have Successfully Selected Your Chef" style="width:100%;display:block" />
                          <div style="padding:24px;color:#1e293b;font-size:14px;line-height:1.65">
                            <h2 style="margin:0 0 10px;color:#0f172a">🎉 Congratulations, ${customerName}!</h2>
                            <p>You have successfully selected your chef through Zomocook! Kindly complete your remaining payment to activate your account and service package.</p>
                            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin:16px 0">
                              <div><strong>Total Amount:</strong> ${totalAmount || 'N/A'}</div>
                              <div><strong>Advance Paid:</strong> ${advanceAmount || 'N/A'}</div>
                              <div style="color:#059669"><strong>Remaining Amount:</strong> ${remainingAmount || 'N/A'}</div>
                            </div>
                            ${paymentLink ? `<p style="text-align:center;margin:20px 0"><a href="${paymentLink}" style="display:inline-block;background:#059669;color:#fff;padding:12px 26px;border-radius:8px;text-decoration:none;font-weight:bold">💳 Pay Now</a></p>` : ''}
                            <p style="margin-top:16px">✅ Account Activation<br/>✅ Service Package Activation<br/>✅ Package Benefits &amp; Replacement Support</p>
                            <p style="color:#64748b;font-size:12px;margin-top:18px">Thank you for trusting Zomocook! ❤️<br/>Team Zomocook — Your Trusted Hiring Partner</p>
                          </div>
                        </div>
                      </div>
                    `,
                });
                results.email.success = true;
                results.email.detail = `Sent to ${targetEmail}`;
            } catch (mailErr) {
                results.email.detail = mailErr.message;
            }
        }

        // 3. In-app Notification
        if (sendPush && job?.createdBy) {
            results.push.attempted = true;
            try {
                const Notification = require('../models/Notification');
                await Notification.create({
                    user: job.createdBy,
                    title: `Congratulations, ${customerName}!`,
                    message: `Complete your remaining payment (${remainingAmount}) to activate your Zomocook service package.`,
                    type: 'payment_reminder',
                    relatedId: job._id,
                });
                results.push.success = true;
                results.push.detail = 'App notification created';
            } catch (pushErr) {
                results.push.detail = pushErr.message;
            }
        }

        res.status(200).json({
            success: true,
            message: 'Payment reminder processed',
            results,
        });
    } catch (error) {
        console.error('sendPaymentReminder error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    ...oldExports,
    formatJobNotification,
    getRemaining75Percent,
    applyForJob,
    resendJobNotification,
    completePayment,
    completeRemainingPayment,
    sendPaymentReminder,
    createCommercialWebJob,
    assignStaffToJob,
    startJobWithOtp,
    completeJobWithOtp,
    getAssignedStaff
};

