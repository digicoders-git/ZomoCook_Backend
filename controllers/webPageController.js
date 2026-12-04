const WebPage = require('../models/WebPage');
const WebCmsItem = require('../models/WebCmsItem');

const normalizeSlug = (raw = '') => {
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-/]/g, '');
};

// Default reusable templates
const DEFAULT_TEMPLATES = [
  {
    kind: 'template',
    name: 'Service Page Template',
    key: 'service-page-template',
    status: 'active',
    order: 1,
    data: {
      description: 'Hero banner, 4 service cards, Why Choose Us, How It Works, FAQs and CTA',
      pageType: 'Service Page',
      sections: [
        {
          id: 'sec-hero-1',
          type: 'hero',
          label: 'Hero / Banner',
          enabled: true,
          content: {
            heading: 'Hire a Professional Cook in Your City',
            subheading: 'Verified, Experienced and Reliable Home Cooks for Families, Bachelors and Working Professionals.',
            features: ['Trained & Verified Cooks', 'Trial Before Final Hiring', 'Easy & Hassle-Free Process'],
            primaryBtnText: 'Hire a Cook Now',
            primaryBtnUrl: '/#services',
            secondaryBtnText: 'Get a Free Consultation',
            secondaryBtnUrl: '/contact',
            image: '/chef-occasion.jpg'
          },
          design: { backgroundColor: '#fff5f5', textColor: '#0f172a', accentColor: '#dc2626', paddingY: 'md', alignment: 'left' }
        },
        {
          id: 'sec-services-1',
          type: 'services',
          label: 'Service Cards',
          enabled: true,
          content: {
            badge: 'Our Services',
            heading: 'Our Cook Hiring Services',
            subheading: 'Choose from a wide range of verified kitchen staff for your home or business needs.',
            columns: 4,
            cards: [
              { icon: '🏠', title: 'Home Cook', description: 'Daily cooking support for families & bachelors', link: '/services/domestic-cook' },
              { icon: '👨‍🍳', title: 'Chef on Demand', description: 'Professional chef for parties, events & occasions', link: '/services/chef-for-party' },
              { icon: '🏨', title: 'Commercial Staffing', description: 'Cooks, chefs & kitchen team for Hotels, Restaurants & Cafes', link: '/services/hotel-staff' },
              { icon: '🍽️', title: 'Trained Kitchen Staff', description: 'Helpers, stewards and allied kitchen staff', link: '/services/daily-staff' }
            ]
          },
          design: { backgroundColor: '#ffffff', textColor: '#0f172a', accentColor: '#dc2626', paddingY: 'md', alignment: 'center' }
        },
        {
          id: 'sec-faqs-1',
          type: 'faqs',
          label: 'FAQs',
          enabled: true,
          content: {
            heading: 'Frequently Asked Questions',
            subheading: 'Quick answers about hiring cooks and kitchen staff with ZomoCook.',
            items: [
              { question: 'Are all cooks background verified?', answer: 'Yes, every cook and chef undergoes Aadhaar KYC, police verification, and cooking skill trials.' },
              { question: 'Can I take a trial before finalizing?', answer: 'Yes, we provide a trial period and replacement guarantee so you hire with full confidence.' }
            ]
          },
          design: { backgroundColor: '#f8fafc', textColor: '#0f172a', accentColor: '#2563eb', paddingY: 'md', alignment: 'center' }
        }
      ]
    }
  },
  {
    kind: 'template',
    name: 'City Landing Template',
    key: 'city-landing-template',
    status: 'active',
    order: 2,
    data: {
      description: 'SEO-focused City Hiring Landing Page with Hero, Services, Why Choose Us, How It Works & Enquiry Form',
      pageType: 'City Page',
      sections: [
        {
          id: 'sec-hero-city',
          type: 'hero',
          label: 'Hero / Banner',
          enabled: true,
          content: {
            heading: 'Hire Verified Home Cooks & Chefs in Lucknow',
            subheading: 'Trusted domestic cooks, restaurant chefs & party cooks with background verification.',
            features: ['100% KYC Verified Staff', 'Free Replacement Guarantee', 'Flexible 10hr & 24hr Plans'],
            primaryBtnText: 'Book a Cook Today',
            primaryBtnUrl: '/#services',
            secondaryBtnText: 'Talk to Expert',
            secondaryBtnUrl: '/contact',
            image: '/chef-occasion-female.jpg'
          },
          design: { backgroundColor: '#f0f9ff', textColor: '#0f172a', accentColor: '#1d4ed8', paddingY: 'md', alignment: 'left' }
        },
        {
          id: 'sec-how-city',
          type: 'how_it_works',
          label: 'How It Works',
          enabled: true,
          content: {
            heading: 'How ZomoCook Works',
            subheading: 'Get a verified cook at your doorstep in 3 simple steps.',
            steps: [
              { step: '01', title: 'Share Requirement', description: 'Choose your city, food preference and timing.' },
              { step: '02', title: 'Shortlist & Trial', description: 'Interview verified cooks and take a cooking trial.' },
              { step: '03', title: 'Hire with Guarantee', description: 'Onboard smoothly with ZomoCook replacement support.' }
            ]
          },
          design: { backgroundColor: '#ffffff', textColor: '#0f172a', accentColor: '#1d4ed8', paddingY: 'md', alignment: 'center' }
        },
        {
          id: 'sec-cta-city',
          type: 'cta',
          label: 'Call To Action (CTA)',
          enabled: true,
          content: {
            heading: 'Ready to Hire Your Ideal Cook?',
            subheading: 'Post your requirement in 60 seconds and get verified profiles today.',
            buttonText: 'Post Requirement Now',
            buttonUrl: '/#services'
          },
          design: { backgroundColor: '#1e3a8a', textColor: '#ffffff', accentColor: '#dc2626', paddingY: 'md', alignment: 'center' }
        }
      ]
    }
  }
];

// =========================================================================
// PUBLIC ENDPOINTS (FOR NEXT.JS WEBSITE)
// =========================================================================

exports.getPublicPageBySlug = async (req, res) => {
  try {
    const slug = normalizeSlug(req.params.slug || '');
    const isPreview = req.query.preview === 'true';

    // Check redirect first
    const redirectItem = await WebCmsItem.findOne({
      kind: 'redirect',
      status: 'active',
      'data.fromSlug': slug
    });
    if (redirectItem && redirectItem.data?.toUrl) {
      return res.json({
        success: true,
        redirect: {
          toUrl: redirectItem.data.toUrl,
          code: Number(redirectItem.data.code) || 301
        }
      });
    }

    const query = isPreview ? { slug } : { slug, status: 'Published' };
    const page = await WebPage.findOne(query);
    if (!page) {
      return res.status(404).json({ success: false, message: 'Page not found' });
    }

    res.json({ success: true, page });
  } catch (error) {
    console.error('[getPublicPageBySlug Error]:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getPublicPagesList = async (req, res) => {
  try {
    const { pageType } = req.query;
    const query = { status: 'Published' };
    if (pageType) query.pageType = pageType;

    const pages = await WebPage.find(query)
      .select('title slug pageType cityName seo publishedAt createdAt updatedAt')
      .sort({ publishedAt: -1, createdAt: -1 });

    res.json({ success: true, pages });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getPublicCmsConfig = async (req, res) => {
  try {
    const items = await WebCmsItem.find({ status: 'active' }).sort({ order: 1, createdAt: 1 });
    const menus = items.filter(i => i.kind === 'menu');
    const headerFooter = items.find(i => i.kind === 'header_footer')?.data || null;
    const redirects = items.filter(i => i.kind === 'redirect');
    const faqs = items.filter(i => i.kind === 'faq');
    const seoGlobal = items.find(i => i.kind === 'seo_global')?.data || null;
    const settings = items.find(i => i.kind === 'cms_settings')?.data || null;

    res.json({
      success: true,
      menus,
      headerFooter,
      redirects,
      faqs,
      seoGlobal,
      settings
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// =========================================================================
// ADMIN PAGE ENDPOINTS
// =========================================================================

exports.getAllPages = async (req, res) => {
  try {
    // Auto-seed starter pages on first load if collection is empty
    const totalCount = await WebPage.countDocuments();
    if (totalCount === 0) {
      await WebPage.insertMany([
        {
          title: 'Hire a Cook in Lucknow',
          slug: 'hire-cook-in-lucknow',
          pageType: 'City Page',
          template: 'City Landing Template',
          status: 'Published',
          cityName: 'Lucknow',
          sections: DEFAULT_TEMPLATES[1]?.data?.sections || [],
          seo: {
            metaTitle: 'Hire a Professional Cook in Lucknow | Home Cook Services | ZomoCook',
            metaDescription: 'Hire verified and experienced home cooks in Lucknow with ZomoCook. Get trained, reliable and background-checked cooks for families and bachelors.',
            keywords: ['hire cook in lucknow', 'home cook in lucknow', 'cook services lucknow'],
            indexPage: true,
            followLinks: true
          },
          publishedAt: new Date()
        },
        {
          title: 'Domestic Cook Service',
          slug: 'domestic-cook-service',
          pageType: 'Service Page',
          template: 'Service Page Template',
          status: 'Published',
          sections: DEFAULT_TEMPLATES[0]?.data?.sections || [],
          seo: {
            metaTitle: 'Domestic Home Cook Service | Verified Cooks | ZomoCook',
            metaDescription: 'Book verified, background-checked domestic home cooks for daily Indian & multicuisine meals.',
            keywords: ['domestic cook service', 'home cook', 'zomocook'],
            indexPage: true,
            followLinks: true
          },
          publishedAt: new Date()
        }
      ]);
    }

    const { pageType, status, search } = req.query;
    const query = {};
    if (pageType && pageType !== 'all') query.pageType = pageType;
    if (status && status !== 'all') query.status = status;
    if (search) {
      query.$or = [
        { title: new RegExp(search, 'i') },
        { slug: new RegExp(search, 'i') },
        { cityName: new RegExp(search, 'i') }
      ];
    }

    const pages = await WebPage.find(query)
      .select('-revisions')
      .sort({ updatedAt: -1 });

    res.json({ success: true, pages });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getPageById = async (req, res) => {
  try {
    const page = await WebPage.findById(req.params.id);
    if (!page) return res.status(404).json({ success: false, message: 'Page not found' });
    res.json({ success: true, page });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.checkSlugAvailability = async (req, res) => {
  try {
    const slug = normalizeSlug(req.params.slug || '');
    const { excludeId } = req.query;
    if (!slug) return res.json({ success: true, available: false, slug });

    const query = { slug };
    if (excludeId) query._id = { $ne: excludeId };
    const existing = await WebPage.findOne(query).select('_id');

    res.json({ success: true, available: !existing, slug });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createPage = async (req, res) => {
  try {
    const {
      title,
      slug: rawSlug,
      pageType = 'Service Page',
      template = 'Service Page Template',
      status = 'Draft',
      isFullWidth = false,
      cityName = '',
      sections = [],
      seo = {}
    } = req.body;

    const slug = normalizeSlug(rawSlug || title);
    if (!title || !slug) {
      return res.status(400).json({ success: false, message: 'Page title and slug are required' });
    }

    const existing = await WebPage.findOne({ slug });
    if (existing) {
      return res.status(400).json({ success: false, message: `Slug "/${slug}" is already in use.` });
    }

    const adminName = req.user?.name || req.user?.email || 'Admin';
    const initialRevision = {
      version: 1,
      savedAt: new Date(),
      savedBy: adminName,
      note: status === 'Published' ? 'Initial publish' : 'Initial draft',
      title,
      slug,
      status,
      sections,
      seo
    };

    const page = await WebPage.create({
      title,
      slug,
      pageType,
      template,
      status,
      isFullWidth,
      cityName,
      sections,
      seo,
      revisions: [initialRevision],
      publishedAt: status === 'Published' ? new Date() : null,
      createdBy: adminName,
      updatedBy: adminName
    });

    res.status(201).json({ success: true, page, message: `Page ${status === 'Published' ? 'published' : 'saved as draft'} successfully!` });
  } catch (error) {
    console.error('[createPage Error]:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.updatePage = async (req, res) => {
  try {
    const page = await WebPage.findById(req.params.id);
    if (!page) return res.status(404).json({ success: false, message: 'Page not found' });

    const {
      title,
      slug: rawSlug,
      pageType,
      template,
      status,
      isFullWidth,
      cityName,
      sections,
      seo,
      revisionNote
    } = req.body;

    if (rawSlug !== undefined) {
      const nextSlug = normalizeSlug(rawSlug);
      if (nextSlug !== page.slug) {
        const dup = await WebPage.findOne({ slug: nextSlug, _id: { $ne: page._id } });
        if (dup) {
          return res.status(400).json({ success: false, message: `Slug "/${nextSlug}" is already taken.` });
        }
        page.slug = nextSlug;
      }
    }

    if (title !== undefined) page.title = title;
    if (pageType !== undefined) page.pageType = pageType;
    if (template !== undefined) page.template = template;
    if (status !== undefined) {
      page.status = status;
      if (status === 'Published' && !page.publishedAt) {
        page.publishedAt = new Date();
      }
    }
    if (isFullWidth !== undefined) page.isFullWidth = isFullWidth;
    if (cityName !== undefined) page.cityName = cityName;
    if (sections !== undefined) page.sections = sections;
    if (seo !== undefined) page.seo = seo;

    const adminName = req.user?.name || req.user?.email || 'Admin';
    page.updatedBy = adminName;

    const nextVersion = (page.revisions?.length || 0) + 1;
    page.revisions.push({
      version: nextVersion,
      savedAt: new Date(),
      savedBy: adminName,
      note: revisionNote || (page.status === 'Published' ? 'Published update' : 'Saved draft'),
      title: page.title,
      slug: page.slug,
      status: page.status,
      sections: page.sections,
      seo: page.seo
    });

    // Keep latest 30 revisions
    if (page.revisions.length > 30) {
      page.revisions = page.revisions.slice(-30);
    }

    await page.save();
    res.json({ success: true, page, message: 'Page updated successfully!' });
  } catch (error) {
    console.error('[updatePage Error]:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.restoreRevision = async (req, res) => {
  try {
    const page = await WebPage.findById(req.params.id);
    if (!page) return res.status(404).json({ success: false, message: 'Page not found' });

    const ver = Number(req.params.version);
    const rev = page.revisions.find(r => r.version === ver);
    if (!rev) return res.status(404).json({ success: false, message: 'Revision version not found' });

    page.title = rev.title || page.title;
    page.sections = rev.sections || [];
    page.seo = rev.seo || page.seo;

    const adminName = req.user?.name || req.user?.email || 'Admin';
    page.revisions.push({
      version: (page.revisions?.length || 0) + 1,
      savedAt: new Date(),
      savedBy: adminName,
      note: `Restored from v${ver}`,
      title: page.title,
      slug: page.slug,
      status: page.status,
      sections: page.sections,
      seo: page.seo
    });

    await page.save();
    res.json({ success: true, page, message: `Restored to Version v${ver}!` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.deletePage = async (req, res) => {
  try {
    const deleted = await WebPage.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Page not found' });
    res.json({ success: true, message: 'Page deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// =========================================================================
// CMS ITEMS ENDPOINTS (MENUS, HEADER/FOOTER, MEDIA, FAQS, TEMPLATES, REDIRECTS, SETTINGS)
// =========================================================================

exports.getCmsItemsByKind = async (req, res) => {
  try {
    const { kind } = req.params;

    // Auto-seed default templates if empty
    if (kind === 'template') {
      const count = await WebCmsItem.countDocuments({ kind: 'template' });
      if (count === 0) {
        await WebCmsItem.insertMany(DEFAULT_TEMPLATES);
      }
    }

    const items = await WebCmsItem.find({ kind }).sort({ order: 1, createdAt: -1 });
    res.json({ success: true, items });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createOrUpsertCmsItem = async (req, res) => {
  try {
    const { kind } = req.params;
    let payloadData = req.body.data || {};
    if (typeof payloadData === 'string') {
      try { payloadData = JSON.parse(payloadData); } catch { payloadData = {}; }
    }

    // Handle uploaded media file if present
    if (req.file) {
      const fileUrl = `/uploads/${req.file.filename}`;
      payloadData = {
        ...payloadData,
        url: fileUrl,
        filename: req.file.filename,
        mimetype: req.file.mimetype,
        size: req.file.size
      };
    }

    // Normalize redirect fromSlug if kind === 'redirect'
    if (kind === 'redirect' && payloadData.fromSlug) {
      payloadData.fromSlug = normalizeSlug(payloadData.fromSlug);
    }

    // Singleton kinds: header_footer, cms_settings, seo_global
    if (['header_footer', 'cms_settings', 'seo_global'].includes(kind)) {
      const updated = await WebCmsItem.findOneAndUpdate(
        { kind },
        {
          kind,
          name: req.body.name || kind,
          key: kind,
          status: 'active',
          data: payloadData
        },
        { upsert: true, new: true }
      );
      return res.json({ success: true, item: updated, message: 'Settings saved successfully!' });
    }

    const item = await WebCmsItem.create({
      kind,
      name: req.body.name || req.file?.originalname || 'Untitled',
      key: req.body.key || '',
      status: req.body.status || 'active',
      order: Number(req.body.order) || 0,
      data: payloadData
    });

    res.status(201).json({ success: true, item, message: 'Saved successfully!' });
  } catch (error) {
    console.error('[createOrUpsertCmsItem Error]:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateCmsItem = async (req, res) => {
  try {
    const item = await WebCmsItem.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });

    if (req.body.name !== undefined) item.name = req.body.name;
    if (req.body.status !== undefined) item.status = req.body.status;
    if (req.body.order !== undefined) item.order = Number(req.body.order);
    if (req.body.data !== undefined) {
      let nextData = req.body.data;
      if (item.kind === 'redirect' && nextData.fromSlug) {
        nextData = { ...nextData, fromSlug: normalizeSlug(nextData.fromSlug) };
      }
      item.data = nextData;
    }

    await item.save();
    res.json({ success: true, item, message: 'Updated successfully!' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.deleteCmsItem = async (req, res) => {
  try {
    const deleted = await WebCmsItem.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Item not found' });
    res.json({ success: true, message: 'Deleted successfully!' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
