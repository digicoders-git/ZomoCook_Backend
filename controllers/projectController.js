const Project = require('../models/Project');

const SEED_PROJECTS = [
  {
    name: 'The Awadh Table',
    type: 'Restaurant',
    contactName: 'Rajeev Tiwari',
    contactNo: '+91 9876501001',
    state: 'Uttar Pradesh',
    city: 'Lucknow',
    req: ['Kitchen Planning', 'Staffing'],
    opening: '2027-01-15',
    capacity: '51–100 Covers',
    cuisine: ['Awadhi', 'Mughlai'],
    status: 'Upcoming',
    manager: 'Amit Sharma',
    bannerPhoto: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=900&q=80',
    description: 'Fine-dining Awadhi restaurant hiring Tandoor Chef, Indian Chef, Kitchen Helpers and Captain.',
    source: 'admin',
  },
  {
    name: 'Brew & Bite Café',
    type: 'Café',
    contactName: 'Simran Kapoor',
    contactNo: '+91 9876501002',
    state: 'Uttar Pradesh',
    city: 'Noida',
    req: ['Staffing', 'Staff Training'],
    opening: '2026-12-20',
    capacity: '31–50 Covers',
    cuisine: ['Continental', 'Café'],
    status: 'Upcoming',
    manager: 'Neha Verma',
    bannerPhoto: 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=900&q=80',
    description: 'Modern café requiring Barista, Continental Chef and Waiter Team.',
    source: 'admin',
  },
  {
    name: 'Urban Spice Kitchen',
    type: 'Cloud Kitchen',
    contactName: 'Vikram Mehta',
    contactNo: '+91 9876501003',
    state: 'Delhi',
    city: 'Delhi',
    req: ['Kitchen Planning', 'Menu Designing'],
    opening: '2026-11-10',
    capacity: 'Delivery Kitchen',
    cuisine: ['Chinese', 'Multi-cuisine'],
    status: 'Running',
    manager: 'Rahul Singh',
    bannerPhoto: 'https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=900&q=80',
    description: 'Multi-brand cloud kitchen setup in South Delhi looking for Chinese Chef and Commis staff.',
    source: 'admin',
  },
  {
    name: 'Royal Orchid Residency',
    type: 'Hotel',
    contactName: 'Sandeep Joshi',
    contactNo: '+91 9876501004',
    state: 'Maharashtra',
    city: 'Mumbai',
    req: ['Staffing', 'Staff Training'],
    opening: '2026-10-01',
    capacity: '101–150 Covers',
    cuisine: ['Multi-cuisine'],
    status: 'Running',
    manager: 'Priya Nair',
    bannerPhoto: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=80',
    description: 'Full-service business hotel requiring Executive Chef, Sous Chef, Housekeeping & Waiters.',
    source: 'admin',
  },
  {
    name: 'Pink City Bistro',
    type: 'Restaurant',
    contactName: 'Ananya Rathore',
    contactNo: '+91 9876501005',
    state: 'Rajasthan',
    city: 'Jaipur',
    req: ['Menu Designing', 'Staffing'],
    opening: '2027-02-05',
    capacity: '31–50 Covers',
    cuisine: ['Continental', 'Italian'],
    status: 'Upcoming',
    manager: 'Amit Sharma',
    bannerPhoto: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=900&q=80',
    description: 'Heritage bistro launching soon in Jaipur; hiring Continental, Italian & Bakery specialists.',
    source: 'admin',
  },
  {
    name: 'Gurugram Food Court',
    type: 'Food Court',
    contactName: 'Rohit Bansal',
    contactNo: '+91 9876501006',
    state: 'Haryana',
    city: 'Gurugram',
    req: ['Kitchen Planning', 'Staffing'],
    opening: '2026-09-15',
    capacity: '151–200 Covers',
    cuisine: ['Multi-cuisine', 'Fast Food / QSR'],
    status: 'Running',
    manager: 'Neha Verma',
    bannerPhoto: 'https://images.unsplash.com/photo-1552566626-52f8b828add9?auto=format&fit=crop&w=900&q=80',
    description: 'High-footfall corporate food court requiring QSR cooks, South Indian & North Indian chefs.',
    source: 'admin',
  },
  {
    name: 'Indiranagar Social',
    type: 'Café',
    contactName: 'Karthik Rao',
    contactNo: '+91 9876501007',
    state: 'Karnataka',
    city: 'Bengaluru',
    req: ['Staff Training', 'Menu Designing'],
    opening: '2026-08-20',
    capacity: '51–100 Covers',
    cuisine: ['Café', 'Bakery'],
    status: 'Closed',
    manager: 'Rahul Singh',
    bannerPhoto: 'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=900&q=80',
    description: 'Completed staffing and kitchen onboarding for café & bakery operations.',
    source: 'admin',
  },
  {
    name: 'Gomti Grand Hotel',
    type: 'Hotel',
    contactName: 'Alok Mishra',
    contactNo: '+91 9876501008',
    state: 'Uttar Pradesh',
    city: 'Lucknow',
    req: ['Kitchen Planning', 'Staffing', 'Staff Training'],
    opening: '2026-12-28',
    capacity: '101–150 Covers',
    cuisine: ['Indian', 'Awadhi'],
    status: 'Running',
    manager: 'Priya Nair',
    bannerPhoto: 'https://images.unsplash.com/photo-1544148103-0773bf10d330?auto=format&fit=crop&w=900&q=80',
    description: 'Luxury banquet and hotel property hiring complete kitchen & F&B service brigade.',
    source: 'admin',
  },
];

async function ensureSeeded() {
  const count = await Project.countDocuments();
  if (count === 0) {
    await Project.insertMany(SEED_PROJECTS);
  }
}

exports.getProjects = async (req, res) => {
  try {
    await ensureSeeded();

    const { status, state, city, manager, search, month, year } = req.query;
    const allProjects = await Project.find({}).sort({ createdAt: -1 }).lean();

    const kpis = {
      total: allProjects.length,
      upcoming: allProjects.filter((p) => p.status === 'Upcoming').length,
      running: allProjects.filter((p) => p.status === 'Running').length,
      closed: allProjects.filter((p) => p.status === 'Closed').length,
    };

    const filtered = allProjects.filter((p) => {
      if (status && p.status.toLowerCase() !== String(status).toLowerCase()) return false;
      if (state && p.state !== state) return false;
      if (city && p.city !== city) return false;
      if (manager && (p.manager || 'Unassigned') !== manager) return false;
      if (month !== undefined && month !== '') {
        if (!p.opening) return false;
        const d = new Date(p.opening);
        if (isNaN(d.getTime()) || d.getMonth() !== Number(month)) return false;
      }
      if (year && (!p.opening || !String(p.opening).startsWith(String(year)))) return false;
      if (search) {
        const q = String(search).trim().toLowerCase();
        const qDigits = q.replace(/\D/g, '');
        const haystack = [
          p.name,
          p.contactNo,
          p.contactName,
          p.city,
          p.state,
          p.type,
          ...(p.req || []),
          ...(p.cuisine || []),
        ]
          .join(' ')
          .toLowerCase();
        const phoneDigits = String(p.contactNo || '').replace(/\D/g, '');
        const textMatch = haystack.includes(q);
        const phoneMatch = qDigits.length >= 3 && phoneDigits.includes(qDigits);
        if (!textMatch && !phoneMatch) return false;
      }
      return true;
    });

    res.json({ success: true, projects: filtered, kpis });
  } catch (err) {
    console.error('getProjects error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to load projects' });
  }
};

exports.createProject = async (req, res) => {
  try {
    const {
      name,
      type,
      contactName,
      contactNo,
      state,
      city,
      req: requirements,
      opening,
      capacity,
      cuisine,
      status,
      manager,
      bannerPhoto,
      description,
      source,
    } = req.body;

    if (!name || !contactNo || !state || !city) {
      return res.status(400).json({
        success: false,
        message: 'Project name, contact number, state and city are required.',
      });
    }

    const project = await Project.create({
      name: String(name).trim(),
      type: type || 'Restaurant',
      contactName: contactName ? String(contactName).trim() : '',
      contactNo: String(contactNo).trim(),
      state: String(state).trim(),
      city: String(city).trim(),
      req: Array.isArray(requirements) ? requirements : [],
      opening: opening || '',
      capacity: capacity || '',
      cuisine: Array.isArray(cuisine) ? cuisine : [],
      status: ['Upcoming', 'Running', 'Closed'].includes(status) ? status : 'Upcoming',
      manager: manager || 'Unassigned',
      bannerPhoto: bannerPhoto || '',
      description: description || '',
      source: source === 'admin' ? 'admin' : 'website',
    });

    res.status(201).json({ success: true, project, message: 'Project created successfully.' });
  } catch (err) {
    console.error('createProject error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to create project' });
  }
};

exports.updateProject = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = { ...req.body };
    delete updates._id;
    const project = await Project.findByIdAndUpdate(id, updates, { new: true });
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    res.json({ success: true, project, message: 'Project updated successfully.' });
  } catch (err) {
    console.error('updateProject error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to update project' });
  }
};

exports.updateProjectStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!['Upcoming', 'Running', 'Closed'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status value' });
    }
    const project = await Project.findByIdAndUpdate(id, { status }, { new: true });
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    res.json({ success: true, project, message: 'Project status updated.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to update status' });
  }
};

exports.assignProjectManager = async (req, res) => {
  try {
    const { id } = req.params;
    const { manager } = req.body;
    const project = await Project.findByIdAndUpdate(
      id,
      { manager: manager || 'Unassigned' },
      { new: true }
    );
    if (!project) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    res.json({ success: true, project, message: 'Lead manager assigned.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to assign manager' });
  }
};

exports.deleteProject = async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await Project.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Project not found' });
    }
    res.json({ success: true, message: 'Project deleted successfully.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to delete project' });
  }
};
