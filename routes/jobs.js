const express = require("express");
const router = express.Router();
const path = require("path");
const fs = require("fs");

// In-memory storage for jobs (in production, use a database)
let jobs = [];

// Load initial jobs from file if it exists
const jobsFilePath = path.join(__dirname, "../data/jobs.json");
try {
  if (fs.existsSync(jobsFilePath)) {
    const data = fs.readFileSync(jobsFilePath, "utf8");
    jobs = JSON.parse(data);
    // Normalize some legacy date formats (YYYY-MM-DD) to ISO end-of-day UTC
    jobs = jobs.map((j) => {
      if (j.lastDate && !j.lastDate.includes("T")) {
        // form YYYY-MM-DD -> set to end of day UTC
        const iso = new Date(j.lastDate + "T23:59:59Z").toISOString();
        j.lastDate = iso;
      }
      // ensure status field exists
      if (!j.status) j.status = "active";
      return j;
    });
  }
} catch (error) {
  console.error("Error loading jobs data:", error);
}

// Initialize sample data if none
if (jobs.length === 0) {
  jobs = [
    {
      id: "1",
      title: "Senior Frontend Developer",
      description:
        "We are looking for an experienced Frontend Developer to join our dynamic team.",
      requirements:
        "5+ years of experience with React.js\nStrong proficiency in JavaScript, HTML, CSS",
      location: "New York, NY",
      salary: "$120,000 - $150,000",
      type: "Full-time",
      createdDate: new Date().toISOString(),
      lastDate: null,
      status: "active",
    },
  ];
  saveJobsToFile();
}

/**
 * Save jobs to JSON file
 */
function saveJobsToFile() {
  try {
    const dataDir = path.dirname(jobsFilePath);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(jobsFilePath, JSON.stringify(jobs, null, 2));
  } catch (error) {
    console.error("Error saving jobs data:", error);
  }
}

/**
 * GET /api/jobs - returns active jobs (or optionally all if query param showExpired=true)
 */
router.get("/", (req, res) => {
  try {
    const showExpired = req.query.showExpired === "true";
    if (showExpired) return res.json(jobs);
    const visible = jobs.filter((j) => j.status !== "expired");
    res.json(visible);
  } catch (error) {
    console.error("Error fetching jobs:", error);
    res.status(500).json({ success: false, message: "Failed to fetch jobs" });
  }
});

/**
 * GET /api/jobs/:id - returns job by id (even expired; frontend can handle display)
 */
router.get("/:id", (req, res) => {
  try {
    const jobId = req.params.id;
    console.log(`[GET] Fetching job with ID: ${jobId}`);

    // Use loose comparison or String conversion to be safe
    const job = jobs.find((j) => String(j.id) === String(jobId));

    if (!job) {
      console.warn(`[GET] Job not found: ${jobId}`);
      return res.status(404).json({ success: false, message: "Job not found" });
    }

    res.json(job);
  } catch (error) {
    console.error("Error fetching job:", error);
    res.status(500).json({ success: false, message: "Failed to fetch job" });
  }
});

module.exports = router;
module.exports.jobs = jobs;
module.exports.saveJobsToFile = saveJobsToFile;
