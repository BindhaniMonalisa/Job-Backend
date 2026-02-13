const express = require("express");
const router = express.Router();
const { jobs, saveJobsToFile } = require("./jobs");

// Simple authentication middleware (for demo purposes)
// In production, replace with JWT and proper auth
const authenticateAdmin = (req, res, next) => {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (token === "demo-admin-token" || process.env.NODE_ENV === "development") {
    next();
  } else {
    res
      .status(401)
      .json({
        success: false,
        message: "Unauthorized: Invalid or missing token",
      });
  }
};

/**
 * POST /api/admin/login - Admin authentication
 */
router.post("/login", (req, res) => {
  try {
    const { username, password } = req.body;
    if (username === "admin" && password === "password") {
      res.json({
        success: true,
        message: "Login successful",
        token: "demo-admin-token",
        user: { username: "admin" },
      });
    } else {
      res.status(401).json({ success: false, message: "Invalid credentials" });
    }
  } catch (error) {
    console.error("Login error:", error);
    res
      .status(500)
      .json({ success: false, message: "Server error during login" });
  }
});

/**
 * POST /api/admin/jobs - Create new job (accepts lastDate)
 */
router.post("/jobs", authenticateAdmin, (req, res) => {
  try {
    const {
      title,
      description,
      requirements,
      location,
      salary,
      type,
      lastDate,
    } = req.body;
    // Normalize lastDate: accept YYYY-MM-DD or full ISO. Store ISO end-of-day UTC if provided.
    let normalizedLastDate = null;
    if (lastDate) {
      // if it's like YYYY-MM-DD, append end-of-day UTC
      normalizedLastDate = lastDate.includes("T")
        ? new Date(lastDate).toISOString()
        : new Date(lastDate + "T23:59:59Z").toISOString();
    }
    const newJob = {
      id: Date.now().toString(),
      title,
      description,
      requirements,
      location,
      salary,
      type,
      createdDate: new Date().toISOString(),
      lastDate: normalizedLastDate,
      status: "active",
      reminderSent: false,
    };
    jobs.push(newJob);
    saveJobsToFile();

    res
      .status(201)
      .json({
        success: true,
        message: "Job created successfully",
        job: newJob,
      });
  } catch (error) {
    console.error("Error creating job:", error);
    res.status(500).json({ success: false, message: "Failed to create job" });
  }
});

/**
 * PUT /api/admin/jobs/:id - Update existing job
 */
router.put("/jobs/:id", authenticateAdmin, (req, res) => {
  try {
    const jobId = req.params.id;
    const {
      title,
      description,
      requirements,
      location,
      salary,
      type,
      lastDate,
    } = req.body;
    const jobIndex = jobs.findIndex((j) => j.id === jobId);
    if (jobIndex === -1)
      return res.status(404).json({ success: false, message: "Job not found" });

    let normalizedLastDate = jobs[jobIndex].lastDate;
    if (lastDate !== undefined) {
      normalizedLastDate = lastDate
        ? lastDate.includes("T")
          ? new Date(lastDate).toISOString()
          : new Date(lastDate + "T23:59:59Z").toISOString()
        : null;
    }

    jobs[jobIndex] = {
      ...jobs[jobIndex],
      title: title || jobs[jobIndex].title,
      description: description || jobs[jobIndex].description,
      requirements: requirements || jobs[jobIndex].requirements,
      location: location || jobs[jobIndex].location,
      salary: salary || jobs[jobIndex].salary,
      type: type || jobs[jobIndex].type,
      lastDate: normalizedLastDate,
      // Reset reminderSent if lastDate changed
      reminderSent:
        normalizedLastDate !== jobs[jobIndex].lastDate
          ? false
          : jobs[jobIndex].reminderSent,
      // If previously expired but lastDate extended to future, revive it
      status:
        jobs[jobIndex].status === "expired" &&
        normalizedLastDate &&
        new Date(normalizedLastDate) > new Date()
          ? "active"
          : jobs[jobIndex].status,
    };

    saveJobsToFile();
    res.json({
      success: true,
      message: "Job updated successfully",
      job: jobs[jobIndex],
    });
  } catch (error) {
    console.error("Error updating job:", error);
    res.status(500).json({ success: false, message: "Failed to update job" });
  }
});

/**
 * DELETE /api/admin/jobs/:id - Delete job immediately
 */
router.delete("/jobs/:id", authenticateAdmin, (req, res) => {
  try {
    const jobId = req.params.id;
    const jobIndex = jobs.findIndex((j) => j.id === jobId);
    if (jobIndex === -1)
      return res.status(404).json({ success: false, message: "Job not found" });
    const deletedJob = jobs.splice(jobIndex, 1)[0];
    saveJobsToFile();
    res.json({
      success: true,
      message: "Job deleted successfully",
      job: deletedJob,
    });
  } catch (error) {
    console.error("Error deleting job:", error);
    res.status(500).json({ success: false, message: "Failed to delete job" });
  }
});

module.exports = router;
