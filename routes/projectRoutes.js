const express = require('express');
const router = express.Router();
const {
  getProjects,
  createProject,
  updateProject,
  updateProjectStatus,
  assignProjectManager,
  deleteProject,
} = require('../controllers/projectController');

router.get('/', getProjects);
router.post('/', createProject);
router.put('/:id', updateProject);
router.patch('/:id/status', updateProjectStatus);
router.patch('/:id/manager', assignProjectManager);
router.delete('/:id', deleteProject);

module.exports = router;
