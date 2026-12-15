const User = require('../models/User');
const Otp = require('../models/Otp');
const Role = require('../models/Role');
const Candidate = require('../models/Candidate');
const jwt = require('jsonwebtoken');
const smsService = require('../services/smsService');

// Generate JWT
const generateToken = (id) => {
    return jwt.sign({ id }, process.env.JWT_SECRET, {
        expiresIn: '365d',
    });
};

/**
 * @desc    Get all staff users
 * @route   GET /api/users
 * @access  Private
 */
exports.getUsers = async (req, res) => {
    try {
        const { search, role, status } = req.query;
        let query = {};
        if (search) {
            query.$or = [
                { name: new RegExp(search, 'i') },
                { email: new RegExp(search, 'i') },
                { phone: new RegExp(search, 'i') }
            ];
        }
        if (role) {
            query.role = role;
        }

        if (status) query.status = status;

        if (!role) {
            // Exclude app roles (Cook, User, Customer) from Staff User List
            const rolesToExclude = await Role.find({ 
                name: { $in: [new RegExp('^cook$', 'i'), new RegExp('^user$', 'i'), new RegExp('^customer$', 'i')] } 
            });
            const excludedRoleIds = rolesToExclude.map(r => r._id);
            if (excludedRoleIds.length > 0) {
                query.role = { $nin: excludedRoleIds };
            }
        }

        const page = parseInt(req.query.page, 10) || 1;
        const limit = parseInt(req.query.limit, 10) || 10;
        const startIndex = (page - 1) * limit;

        const total = await User.countDocuments(query);
        const users = await User.find(query).populate('role').sort({ createdAt: -1 }).skip(startIndex).limit(limit);
        
        res.status(200).json({ 
            success: true, 
            count: users.length, 
            total,
            page,
            totalPages: Math.ceil(total / limit),
            users 
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Get staff user by ID
 * @route   GET /api/users/:id
 * @access  Private
 */
exports.getUserById = async (req, res) => {
    try {
        const user = await User.findById(req.params.id).populate('role');
        if (!user) return res.status(404).json({ success: false, message: 'User not found' });
        res.status(200).json({ success: true, user });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Create new staff user
 * @route   POST /api/users
 * @access  Private
 */
exports.createUser = async (req, res) => {
    try {
        const { name, email, phone, password, role, status, jobActions } = req.body;
        
        if (email) {
            const userExists = await User.findOne({ email });
            if (userExists) return res.status(400).json({ success: false, message: 'User with this email already exists' });
            
            const Admin = require('../models/Admin');
            const adminExists = await Admin.findOne({ email });
            if (adminExists) return res.status(400).json({ success: false, message: 'An admin account with this email already exists' });
        }

        const userData = { name, email, phone, password, role, status, jobActions };
        if (req.file) userData.profilePic = req.file.path;

        const user = await User.create(userData);
        res.status(201).json({ success: true, message: 'User created successfully', user });
    } catch (error) {
        res.status(400).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Update staff user
 * @route   PUT /api/users/:id
 * @access  Private
 */
exports.updateUser = async (req, res) => {
    try {
        if (req.body.email) {
            const userExists = await User.findOne({ email: req.body.email, _id: { $ne: req.params.id } });
            if (userExists) return res.status(400).json({ success: false, message: 'User with this email already exists' });
            
            const Admin = require('../models/Admin');
            const adminExists = await Admin.findOne({ email: req.body.email });
            if (adminExists) return res.status(400).json({ success: false, message: 'An admin account with this email already exists' });
        }

        if (req.body.password) {
            const bcrypt = require('bcryptjs');
            const salt = await bcrypt.genSalt(10);
            req.body.password = await bcrypt.hash(req.body.password, salt);
        }

        if (req.file) req.body.profilePic = req.file.path;

        const updatedUser = await User.findByIdAndUpdate(req.params.id, req.body, {
            new: true,
            runValidators: false
        });

        if (!updatedUser) return res.status(404).json({ success: false, message: 'User not found' });

        res.status(200).json({ success: true, message: 'User updated successfully', user: updatedUser });
    } catch (error) {
        res.status(400).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Reset user password / credentials directly from Admin
 * @route   PUT /api/users/:id/reset-password
 * @access  Private
 */
exports.resetUserPassword = async (req, res) => {
    try {
        const { password } = req.body;
        if (!password || password.length < 6) {
            return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long' });
        }

        const bcrypt = require('bcryptjs');
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        let user = await User.findByIdAndUpdate(req.params.id, { password: hashedPassword }, { new: true });
        if (!user) {
            const Admin = require('../models/Admin');
            user = await Admin.findByIdAndUpdate(req.params.id, { password: hashedPassword }, { new: true });
        }

        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        res.status(200).json({
            success: true,
            message: `Credentials reset successfully for ${user.name || 'user'}`
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Delete staff user
 * @route   DELETE /api/users/:id
 * @access  Private
 */
exports.deleteUser = async (req, res) => {
    try {
        const user = await User.findByIdAndDelete(req.params.id);
        if (!user) return res.status(404).json({ success: false, message: 'User not found' });
        res.status(200).json({ success: true, message: 'User deleted successfully' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Send OTP to mobile number
 * @route   POST /api/admin/users/send-otp
 * @access  Public
 */
exports.sendOtp = async (req, res) => {
    try {
        const { phone } = req.body;
        if (!phone) {
            return res.status(400).json({ success: false, message: 'Please provide a phone number' });
        }

        const cleanedPhone = phone.toString().trim();
        const formattedPhone = smsService.formatPhoneNumber(cleanedPhone);

        // Fixed OTP for test number 9696559848
        const isFixedTestPhone = formattedPhone === '9696559848' || cleanedPhone.includes('9696559848');
        const otp = isFixedTestPhone ? '123456' : Math.floor(100000 + Math.random() * 900000).toString();

        // Delete any existing OTP for this phone
        await Otp.deleteMany({
            $or: [
                { phone: cleanedPhone },
                { phone: formattedPhone }
            ]
        });

        // Save OTP to database (expires in 10 minutes)
        await Otp.create({ phone: cleanedPhone, otp });
        if (formattedPhone && formattedPhone !== cleanedPhone) {
            await Otp.create({ phone: formattedPhone, otp });
        }

        console.log(`[OTP Verification] Generated OTP for ${cleanedPhone} (formatted: ${formattedPhone}): ${otp}`);

        // Send OTP SMS via Muzztech DLT SMS service
        const smsResult = await smsService.sendOtpSms(cleanedPhone, otp);

        res.status(200).json({
            success: true,
            message: 'OTP sent successfully',
            otp, // Returning OTP for development/testing and app compatibility
            smsStatus: smsResult.success ? 'sent' : 'failed',
            ...(smsResult.data && { smsData: smsResult.data })
        });
    } catch (error) {
        console.error('[sendOtp] Error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Verify OTP and Register/Login
 * @route   POST /api/admin/users/verify-otp
 * @access  Public
 */
exports.verifyOtp = async (req, res) => {
    try {
        const { phone, otp, fcmToken, role: requestedRole } = req.body;
        if (!phone || !otp) {
            return res.status(400).json({ success: false, message: 'Please provide phone and OTP' });
        }

        const cleanedPhone = phone.toString().trim();
        const formattedPhone = smsService.formatPhoneNumber(cleanedPhone);
        const otpStr = otp.toString().trim();

        // Fixed OTP check for test number 9696559848
        const isFixedTestPhone = formattedPhone === '9696559848' || cleanedPhone.includes('9696559848');
        const isFixedTestOtp = isFixedTestPhone && otpStr === '123456';

        // Default role to 'Customer' if not provided or if 'User' is requested (to map app users to customers)
        let roleName = requestedRole || 'Customer';
        if (roleName.toLowerCase() === 'user') {
            roleName = 'Customer';
        }

        // Find or create the Role document
        let roleDoc = await Role.findOne({ name: { $regex: new RegExp(`^${roleName}$`, 'i') } });
        if (!roleDoc) {
            roleDoc = await Role.create({ name: roleName });
        }

        // Find the latest OTP record
        const otpRecord = await Otp.findOne({
            $or: [
                { phone: cleanedPhone, otp: otpStr },
                { phone: formattedPhone, otp: otpStr },
                { phone: phone, otp: otpStr }
            ]
        });

        if (!otpRecord && !isFixedTestOtp) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
        }

        // OTP verified, delete any existing OTP records for this phone
        await Otp.deleteMany({
            $or: [
                { phone: cleanedPhone },
                { phone: formattedPhone },
                { phone: phone }
            ]
        });

        // Check if user already exists
        let user = await User.findOne({
            $or: [
                { phone: cleanedPhone },
                { phone: formattedPhone },
                { phone: phone }
            ]
        }).populate('role');
        let isNewUser = false;

        if (!user) {
            isNewUser = true;
            // First time user, register
            const defaultName = 'Enter Full Name';

            const userData = {
                phone: formattedPhone || cleanedPhone,
                name: defaultName,
                status: 'Active',
                role: roleDoc._id
            };
            if (fcmToken && fcmToken !== 'optional_fcm_token' && fcmToken.length > 20) {
                userData.fcmToken = fcmToken;
            }
            user = await User.create(userData);
            // Populate role for response consistency
            user = await User.findById(user._id).populate('role');
        } else {
            // Existing user
            let shouldSave = false;
            // If requested role is explicitly provided and different from current role, update it (e.g. Cook / Customer login)
            if (roleDoc) {
                const currentRoleId = (user.role?._id || user.role)?.toString();
                const targetRoleId = roleDoc._id.toString();
                if (currentRoleId !== targetRoleId) {
                    const currentRoleName = (user.role?.name || '').toLowerCase();
                    // Allow switching between standard app roles (Customer/User <-> Cook/Chef)
                    if (!user.role || ['customer', 'user', 'cook', 'chef', ''].includes(currentRoleName)) {
                        user.role = roleDoc._id;
                        shouldSave = true;
                    }
                }
            }
            if (fcmToken && fcmToken !== 'optional_fcm_token' && fcmToken.length > 20) {
                user.fcmToken = fcmToken;
                shouldSave = true;
            }
            if (shouldSave) {
                await user.save();
                user = await User.findById(user._id).populate('role');
            }
        }

        let candidateDoc = null;
        let isProfileComplete = user.isProfileComplete === true;

        // Ensure Customer record exists if the role is Customer (so they appear in CustomerList)
        if (roleDoc.name.toLowerCase() === 'customer') {
            const Customer = require('../models/Customer');
            const reqOrigin = String(req.headers?.origin || req.headers?.referer || '').toLowerCase();
            const clientSource =
                String(req.body?.source || req.headers?.['x-client-source'] || '').toLowerCase() === 'web' ||
                reqOrigin.includes('zomocook.com') ||
                reqOrigin.includes('vercel.app')
                    ? 'web'
                    : 'app';

            let customerDoc = await Customer.findOne({
                $or: [
                    { createdBy: user._id },
                    { contactPhone: cleanedPhone },
                    { contactPhone: formattedPhone },
                    { phone: cleanedPhone },
                    { phone: formattedPhone },
                    { contactPhone: phone }
                ]
            });
            if (!customerDoc) {
                customerDoc = await Customer.create({
                    name: user.name || `User_${(formattedPhone || cleanedPhone).slice(-4)}`,
                    contactName: user.name || `User_${(formattedPhone || cleanedPhone).slice(-4)}`,
                    contactPhone: formattedPhone || cleanedPhone,
                    createdBy: user._id,
                    creatorModel: 'User',
                    source: clientSource
                });
            } else {
                let custChanged = false;
                if (!customerDoc.createdBy) {
                    customerDoc.createdBy = user._id;
                    customerDoc.creatorModel = 'User';
                    custChanged = true;
                }
                if (!customerDoc.source) {
                    customerDoc.source = clientSource;
                    custChanged = true;
                }
                if (custChanged) await customerDoc.save();
            }

            if (!isProfileComplete) {
                const hasValidName = user.name && user.name.trim() !== '' && !user.name.toLowerCase().includes('enter full name') && !user.name.toLowerCase().startsWith('user_');
                if (hasValidName || user.address || (customerDoc && customerDoc.contactAddress)) {
                    isProfileComplete = true;
                    await User.updateOne({ _id: user._id }, { $set: { isProfileComplete: true } });
                }
            }
        } else if (roleDoc.name.toLowerCase() === 'cook' || roleDoc.name.toLowerCase() === 'chef') {
            // Ensure Candidate record exists if role is Cook/Chef
            const Candidate = require('../models/Candidate');
            const last10 = (formattedPhone || cleanedPhone || user.phone || '').slice(-10);
            candidateDoc = await Candidate.findOne({
                $or: [
                    { createdBy: user._id },
                    { _id: user._id },
                    { phone: cleanedPhone },
                    { phone: formattedPhone },
                    { phone: phone },
                    { phone: last10 ? new RegExp(last10 + '$') : user.phone }
                ]
            });
            if (!candidateDoc) {
                candidateDoc = await Candidate.create({
                    name: user.name && user.name !== 'Enter Full Name' ? user.name : `Cook_${(formattedPhone || cleanedPhone).slice(-4)}`,
                    phone: formattedPhone || cleanedPhone,
                    fcmToken: user.fcmToken || undefined,
                    createdBy: user._id,
                    creatorModel: 'User'
                });
            } else {
                let candUpdates = {};
                if (user.fcmToken && candidateDoc.fcmToken !== user.fcmToken) {
                    candUpdates.fcmToken = user.fcmToken;
                }
                if (!candidateDoc.createdBy) {
                    candUpdates.createdBy = user._id;
                    candUpdates.creatorModel = 'User';
                }
                if (Object.keys(candUpdates).length > 0) {
                    await Candidate.updateOne({ _id: candidateDoc._id }, { $set: candUpdates });
                }
            }

            // Check if Candidate has previously completed details
            const candName = (candidateDoc.name || '').trim();
            const hasCandValidName = candName !== '' && !candName.startsWith('Cook_') && !candName.toLowerCase().includes('enter full name') && !candName.toLowerCase().startsWith('user_');
            const hasCity = !!(candidateDoc.city && candidateDoc.city.trim() !== '');
            const hasGender = !!(candidateDoc.gender && candidateDoc.gender.trim() !== '');
            const hasState = !!(candidateDoc.state && candidateDoc.state.trim() !== '');
            const hasJobPositions = !!(candidateDoc.jobPreference && Array.isArray(candidateDoc.jobPreference.jobPositions) && candidateDoc.jobPreference.jobPositions.length > 0);
            const hasSkills = !!(Array.isArray(candidateDoc.skills) && candidateDoc.skills.length > 0);

            if (user.isProfileComplete || candidateDoc.isProfileComplete || hasCity || hasGender || hasState || hasJobPositions || hasSkills || hasCandValidName) {
                isProfileComplete = true;
                if (!user.isProfileComplete) {
                    await User.updateOne({ _id: user._id }, { $set: { isProfileComplete: true } });
                }
                if (!candidateDoc.isProfileComplete) {
                    await Candidate.updateOne({ _id: candidateDoc._id }, { $set: { isProfileComplete: true } });
                    candidateDoc.isProfileComplete = true;
                }
            }

            // Sync user name / photo if candidate has submitted them
            if (hasCandValidName && (!user.name || user.name === 'Enter Full Name' || user.name.startsWith('Cook_'))) {
                user.name = candName;
                await User.updateOne({ _id: user._id }, { $set: { name: candName } });
            }
            if (candidateDoc.profileImage && (!user.profilePic || user.profilePic.includes('default-user.png'))) {
                user.profilePic = candidateDoc.profileImage;
                await User.updateOne({ _id: user._id }, { $set: { profilePic: candidateDoc.profileImage } });
            }
        }

        // Check if user is active
        const currentStatus = (user.status || 'Active').toLowerCase();
        if (currentStatus === 'inactive' || currentStatus === 'cancelled' || currentStatus === 'expired') {
            return res.status(401).json({ success: false, message: 'Your account is currently inactive. Please contact Admin.' });
        }

        res.status(200).json({
            success: true,
            message: isNewUser ? 'User registered successfully' : 'Logged in successfully',
            isNewUser,
            token: generateToken(user._id),
            isProfileComplete,
            candidate: candidateDoc,
            user: {
                _id: user._id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                profilePic: user.profilePic,
                role: user.role,
                status: user.status,
                isProfileComplete,
                fcmToken: user.fcmToken
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Update current logged-in user profile
 * @route   PUT /api/admin/users/profile
 * @access  Private
 */
exports.updateProfile = async (req, res) => {
    try {
        const userId = req.admin._id;
        const {
            name, email, propertyCategory, address, outletName,
            // Cook specific fields
            dob, gender, languages, maritalStatus, state, city,
            jobCategory, jobType, jobPositions, preferredCities,
            experienceValue, experienceUnit, currentSalary, expectedSalary,
            skills, about
        } = req.body;

        // Helper to parse JSON fields safely
        const parseJsonField = (field) => {
            if (!field) return undefined;
            if (typeof field === 'string') {
                try {
                    return JSON.parse(field);
                } catch (e) {
                    return [field];
                }
            }
            return field;
        };

        // Find user first
        let user = await User.findById(userId).populate('role');
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        // Validate email uniqueness if email is changed
        if (email && email !== user.email) {
            const emailExists = await User.findOne({ email, _id: { $ne: userId } });
            if (emailExists) {
                return res.status(400).json({ success: false, message: 'Email is already in use by another user' });
            }
            user.email = email;
        }

        // Update User fields
        if (name) user.name = name;
        if (propertyCategory) user.propertyCategory = propertyCategory;
        if (address) user.address = address;
        if (outletName) user.outletName = outletName;
        if (about !== undefined) user.about = about;
        if (skills) user.skills = Array.isArray(skills) ? skills : JSON.parse(skills);
        if (req.body.foodPreference) user.foodPreference = req.body.foodPreference;
        if (req.body.profileScore !== undefined) {
            const ps = parseInt(req.body.profileScore, 10);
            if (!isNaN(ps)) user.profileScore = ps;
        }

        // Handle file uploads (profilePic, idProof, addressProof)
        if (req.files) {
            if (req.files.profilePic) {
                user.profilePic = req.files.profilePic[0].path;
            }
        } else if (req.file) {
            user.profilePic = req.file.path;
        }

        user.isProfileComplete = true;
        await user.save();

        // If user has 'Cook' role, create or update Candidate profile
        let candidate = null;
        if (user.role && user.role.name && user.role.name.toLowerCase() === 'cook') {
            const last10 = user.phone ? user.phone.slice(-10) : '';
            candidate = await Candidate.findOne({
                $or: [
                    { _id: user._id },
                    { createdBy: user._id },
                    { phone: last10 ? new RegExp(last10 + '$') : user.phone }
                ]
            });

            const candidateData = {};
            
            if (user.name) candidateData.name = user.name;
            if (user.email) candidateData.email = user.email;
            if (user.phone) candidateData.phone = user.phone;
            if (req.body.dob) {
                const parsedDob = new Date(req.body.dob);
                if (!isNaN(parsedDob.getTime())) {
                    candidateData.dob = parsedDob;
                }
            }
            if (req.body.gender) candidateData.gender = req.body.gender;
            if (req.body.foodPreference) candidateData.foodPreference = req.body.foodPreference;
            if (req.body.highestEducation) candidateData.highestEducation = req.body.highestEducation;
            if (req.body.languages) candidateData.languages = parseJsonField(req.body.languages);
            if (req.body.maritalStatus) candidateData.maritalStatus = req.body.maritalStatus;
            if (req.body.state) candidateData.state = req.body.state;
            if (req.body.city) candidateData.city = req.body.city;
            if (req.body.address) candidateData.address = req.body.address;
            if (user.profilePic) candidateData.profileImage = user.profilePic;

            // Handle documents upload (Aadhar Front & Back, Academic Certificate, Experience Certificate, Police Verification)
            const docs = candidate && candidate.documents ? { ...candidate.documents } : {};
            docs.idProofType = 'Aadhar';
            if (req.files) {
                if (req.files.idProof) {
                    docs.idProof = req.files.idProof[0].path;
                }
                if (req.files.addressProof) {
                    docs.addressProof = req.files.addressProof[0].path;
                }
                if (req.files.academicCertificate) {
                    docs.academicCertificate = req.files.academicCertificate[0].path;
                }
                if (req.files.experienceCertificate) {
                    docs.experienceCertificate = req.files.experienceCertificate[0].path;
                }
                if (req.files.policeVerification) {
                    docs.policeVerification = req.files.policeVerification[0].path;
                }
            }
            candidateData.documents = docs;

            // Handle photoGallery
            let gallery = candidate && Array.isArray(candidate.photoGallery) ? [...candidate.photoGallery] : [];
            if (req.body.photoGallery) {
                const parsedGallery = parseJsonField(req.body.photoGallery);
                if (Array.isArray(parsedGallery)) {
                    gallery = parsedGallery;
                }
            }
            if (req.files && req.files.gallery) {
                const newImgs = req.files.gallery.map(f => f.path);
                gallery.push(...newImgs);
            }
            candidateData.photoGallery = gallery;

            // Handle complex fields if passed as JSON strings or arrays directly
            const complexFields = ['cookingSkills', 'workExperience', 'education', 'careerHighlights', 'socialMedia', 'skills'];
            complexFields.forEach(field => {
                if (req.body[field]) {
                    if (typeof req.body[field] === 'string') {
                        try {
                            const parsed = JSON.parse(req.body[field]);
                            if (field === 'workExperience' && Array.isArray(parsed)) {
                                candidateData.workExperience = {
                                    ...(candidate?.workExperience || {}),
                                    experiences: parsed
                                };
                            } else {
                                candidateData[field] = parsed;
                            }
                        } catch (e) {
                            console.log(`Field ${field} is not valid JSON`);
                        }
                    } else {
                        if (field === 'workExperience' && Array.isArray(req.body[field])) {
                            candidateData.workExperience = {
                                ...(candidate?.workExperience || {}),
                                experiences: req.body[field]
                            };
                        } else {
                            candidateData[field] = req.body[field];
                        }
                    }
                }
            });

            // Handle jobPreference if passed either as object or flat fields
            if (req.body.jobPreference) {
                candidateData.jobPreference = typeof req.body.jobPreference === 'string' ? JSON.parse(req.body.jobPreference) : req.body.jobPreference;
            } else if (req.body.jobCategory || req.body.jobType || req.body.jobPositions || req.body.preferredCities || req.body.experienceValue) {
                candidateData.jobPreference = candidate && candidate.jobPreference ? { ...candidate.jobPreference } : {};
                if (req.body.jobCategory) candidateData.jobPreference.jobCategory = parseJsonField(req.body.jobCategory);
                if (req.body.jobType) candidateData.jobPreference.jobType = parseJsonField(req.body.jobType);
                if (req.body.jobPositions) candidateData.jobPreference.jobPositions = parseJsonField(req.body.jobPositions);
                if (req.body.preferredCities) candidateData.jobPreference.preferredCities = parseJsonField(req.body.preferredCities);
                if (req.body.currentSalary) candidateData.jobPreference.currentSalary = req.body.currentSalary;
                if (req.body.expectedSalary) candidateData.jobPreference.expectedSalary = req.body.expectedSalary;
                if (req.body.experienceValue || req.body.experienceUnit) {
                    candidateData.jobPreference.experience = {
                        value: req.body.experienceValue || candidateData.jobPreference.experience?.value || '0',
                        unit: req.body.experienceUnit || candidateData.jobPreference.experience?.unit || 'years'
                    };
                }
            }

            candidateData.createdBy = user._id;
            candidateData.creatorModel = 'User';
            candidateData.isProfileComplete = true;
            if (req.body.profileScore !== undefined) {
                const ps = parseInt(req.body.profileScore, 10);
                if (!isNaN(ps)) candidateData.profileScore = ps;
            }

            if (!candidate) {
                candidate = await Candidate.create(candidateData);
            } else {
                candidate = await Candidate.findByIdAndUpdate(candidate._id, candidateData, { new: true });
            }
        } else if (user.role && user.role.name && user.role.name.toLowerCase() === 'customer') {
            const Customer = require('../models/Customer');
            const last10 = user.phone ? user.phone.slice(-10) : '';
            let customerDoc = await Customer.findOne({
                $or: [
                    { createdBy: user._id },
                    { contactPhone: last10 ? new RegExp(last10 + '$') : user.phone }
                ]
            });
            
            const customerData = {
                createdBy: user._id,
                creatorModel: 'User'
            };
            if (user.name) {
                customerData.name = user.name;
                customerData.contactName = user.name;
            }
            if (user.email) customerData.email = user.email;
            if (user.phone) customerData.contactPhone = user.phone;
            if (user.propertyCategory) customerData.propertyCategory = user.propertyCategory;
            if (user.address) customerData.contactAddress = user.address;
            if (user.profilePic) customerData.profilePic = user.profilePic;

            if (!customerDoc) {
                await Customer.create(customerData);
            } else {
                await Customer.findByIdAndUpdate(customerDoc._id, customerData, { new: true });
            }
        }

        // Get fully updated user object
        const updatedUser = await User.findById(userId).populate('role');

        const responseData = {
            success: true,
            message: 'Profile updated successfully',
            isProfileComplete: true,
            user: {
                _id: updatedUser._id,
                name: updatedUser.name,
                email: updatedUser.email,
                phone: updatedUser.phone,
                profilePic: updatedUser.profilePic,
                role: updatedUser.role,
                propertyCategory: updatedUser.propertyCategory,
                address: updatedUser.address,
                outletName: updatedUser.outletName,
                status: updatedUser.status,
                isProfileComplete: true,
                fcmToken: updatedUser.fcmToken
            }
        };

        if (candidate) {
            responseData.candidate = candidate;
        }

        res.status(200).json(responseData);
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Get current logged-in user profile
 * @route   GET /api/admin/users/profile
 * @access  Private
 */
exports.getProfile = async (req, res) => {
    try {
        const userId = req.admin._id;
        const user = await User.findById(userId).populate('role');
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        let candidate = null;
        if (user.role && user.role.name && user.role.name.toLowerCase() === 'cook') {
            const rawPhone = user.phone || '';
            const last10 = rawPhone.replace(/\D/g, '').slice(-10);
            candidate = await Candidate.findOne({
                $or: [
                    { createdBy: user._id },
                    { phone: user.phone },
                    ...(last10 ? [{ phone: new RegExp(last10 + '$') }] : [])
                ]
            });
        }

        // Calculate profile completion %
        const profileFields = ['name', 'email', 'phone', 'profilePic', 'address'];
        const cookFields = ['dob', 'gender', 'state', 'city', 'languages', 'maritalStatus'];
        const cookPrefFields = ['jobCategory', 'jobType', 'jobPositions', 'preferredCities', 'currentSalary', 'expectedSalary'];
        let totalFields = profileFields.length;
        let filledFields = profileFields.filter(f => user[f] && user[f] !== 'default-user.png').length;
        if (user.skills && user.skills.length > 0) { totalFields++; filledFields++; }
        if (user.about) { totalFields++; filledFields++; }

        if (candidate) {
            totalFields += cookFields.length + cookPrefFields.length;
            filledFields += cookFields.filter(f => candidate[f] && (Array.isArray(candidate[f]) ? candidate[f].length > 0 : true)).length;
            const pref = candidate.jobPreference || {};
            filledFields += cookPrefFields.filter(f => pref[f] && (Array.isArray(pref[f]) ? pref[f].length > 0 : pref[f])).length;
        }
        const profileCompletion = Math.round((filledFields / totalFields) * 100);

        const responseData = {
            success: true,
            user: {
                _id: user._id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                profilePic: user.profilePic,
                role: user.role,
                propertyCategory: user.propertyCategory,
                address: user.address,
                outletName: user.outletName,
                status: user.status,
                fcmToken: user.fcmToken,
                skills: user.skills,
                about: user.about,
                activePlan: user.activePlan,
                planExpiryDate: user.planExpiryDate,
                currentJobPostLimit: user.currentJobPostLimit,
                jobsPostedInCurrentPlan: user.jobsPostedInCurrentPlan,
                profileCompletion,
                createdAt: user.createdAt,
                updatedAt: user.updatedAt
            }
        };

        if (candidate) {
            responseData.candidate = candidate;
        }

        res.status(200).json(responseData);
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * @desc    Force logout user / invalidate active sessions
 * @route   POST /api/admin/users/:id/logout or /api/users/:id/logout
 * @access  Private (Admin)
 */
exports.forceLogoutUser = async (req, res) => {
    try {
        const { id } = req.params;
        const now = new Date();

        let user = await User.findById(id);
        if (!user) {
            const Admin = require('../models/Admin');
            user = await Admin.findById(id);
        }

        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        user.forceLogoutAt = now;
        user.fcmToken = null;
        await user.save();

        res.status(200).json({
            success: true,
            message: `${user.name || 'User'} has been logged out from all devices successfully.`,
            forceLogoutAt: now
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};


