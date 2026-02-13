const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
require("dotenv").config();

// Import routes
const jobRoutes = require("./routes/jobs"); // router + jobs + saveJobsToFile exported
const applicationRoutes = require("./routes/applications");
const adminRoutes = require("./routes/admin");

const cron = require("node-cron");
const nodemailer = require("nodemailer");

const app = express();
const PORT = process.env.PORT || 5000;

// Security middleware
app.use(helmet());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
});
app.use(limiter);

// Request Logger
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`);
  next();
});

// CORS
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// Routes
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Welcome to the TalentBridge API",
    version: "1.0.0",
    docs: "/api/health",
  });
});

app.use("/api/jobs", jobRoutes);
app.use("/api/apply", applicationRoutes);
app.use("/api/admin", adminRoutes);

// Health
app.get("/api/health", (req, res) => {
  res.json({
    status: "OK",
    message: "TalentBridge API is running",
    timestamp: new Date().toISOString(),
  });
});

// 404
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found",
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error("Error:", err.stack);
  res.status(500).json({
    success: false,
    message: "Something went wrong!",
    error: process.env.NODE_ENV === "production" ? {} : err.message,
  });
});

// ---------- Cron & reminder setup ----------
/**
 * Design:
 * 1) A scheduled job marks jobs expired when lastDate < now. It sets job.status = 'expired' and job.expiredAt = now.
 *    It does NOT immediately delete them.
 * 2) After GRACE_DAYS (default 3) days, expired jobs older than that are permanently removed.
 * 3) A reminder job (REMINDER_DAYS before lastDate) sends an email to ADMIN_EMAIL (if email configured).
 */

try {
  const jobsRef = jobRoutes.jobs; // reference to jobs array
  const saveJobsToFile = jobRoutes.saveJobsToFile;

  const CRON_MARK = process.env.CRON_MARK_EXPIRED_SCHEDULE || "0 2 * * *";
  const CRON_REMINDER = process.env.CRON_REMINDER_SCHEDULE || "0 9 * * *";
  const GRACE_DAYS = parseInt(process.env.GRACE_DAYS || "3", 10);
  const REMINDER_DAYS = parseInt(process.env.REMINDER_DAYS || "2", 10);
  const RUN_IN_DEV =
    (process.env.CRON_RUN_IN_DEVELOPMENT || "false").toLowerCase() === "true";
  const TZ = process.env.APP_TIMEZONE || "UTC";

  const emailConfigured = !!(
    process.env.EMAIL_USER &&
    process.env.EMAIL_PASS &&
    process.env.ADMIN_EMAIL
  );

  // Setup nodemailer transporter if email configured
  let transporter = null;
  if (emailConfigured) {
    transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });
  }

  const shouldRunCron = process.env.NODE_ENV === "production" || RUN_IN_DEV;

  const markExpiredAndCleanup = async () => {
    try {
      console.log(`[Cron][markExpired] running at ${new Date().toISOString()}`);
      const now = new Date();
      // Mark as expired if lastDate exists and < now and status not expired
      let markedCount = 0;
      jobsRef.forEach((job) => {
        if (!job.lastDate) return;
        const jobDate = new Date(job.lastDate);
        if (isNaN(jobDate.getTime())) return;
        if (jobDate < now && job.status !== "expired") {
          job.status = "expired";
          job.expiredAt = new Date().toISOString();
          markedCount++;
        }
      });

      // Permanently delete expired jobs older than GRACE_DAYS
      const before = jobsRef.length;
      const cutoff = new Date(Date.now() - GRACE_DAYS * 24 * 60 * 60 * 1000);
      const remaining = jobsRef.filter((job) => {
        if (job.status !== "expired") return true;
        if (!job.expiredAt) return true;
        const expiredAt = new Date(job.expiredAt);
        if (isNaN(expiredAt.getTime())) return true;
        return expiredAt >= cutoff;
      });

      if (remaining.length !== before || markedCount > 0) {
        jobsRef.length = 0;
        remaining.forEach((j) => jobsRef.push(j));
        saveJobsToFile();
      }

      console.log(
        `[Cron][markExpired] marked=${markedCount}, before=${before}, after=${jobsRef.length}`
      );
    } catch (err) {
      console.error("[Cron][markExpired] error:", err);
    }
  };

  const sendExpiryReminders = async () => {
    try {
      if (!emailConfigured) {
        console.log(
          "[Cron][reminder] email not configured — skipping reminders."
        );
        return;
      }
      console.log(`[Cron][reminder] running at ${new Date().toISOString()}`);
      const now = new Date();
      const targetStart = new Date(
        now.getTime() + REMINDER_DAYS * 24 * 60 * 60 * 1000
      );
      const targetEnd = new Date(targetStart.getTime() + 24 * 60 * 60 * 1000); // entire day

      let sent = 0;
      for (const job of jobsRef) {
        if (!job.lastDate || job.status === "expired") continue;
        const jd = new Date(job.lastDate);
        if (isNaN(jd.getTime())) continue;
        // check if job.lastDate falls on targetStart day (in UTC)
        // We'll compare yyyy-mm-dd
        const toYmd = (d) =>
          new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
            .toISOString()
            .split("T")[0];
        const jobYmd = toYmd(jd);
        const targetYmd = toYmd(targetStart);
        if (jobYmd === targetYmd && !job.reminderSent) {
          // send email
          const mailOptions = {
            from: process.env.EMAIL_USER,
            to: process.env.ADMIN_EMAIL,
            subject: `Reminder: Job "${job.title}" will expire in ${REMINDER_DAYS} day(s)`,
            html: `
              <p>Hi Admin,</p>
              <p>The job <strong>${job.title}</strong> (ID: ${job.id}) is scheduled to expire on <strong>${job.lastDate}</strong>.</p>
              <p>If you want to extend the deadline, please update the job in the admin dashboard.</p>
              <hr/>
              <p>This is an automated reminder from TalentBridge.</p>
            `,
          };
          try {
            await transporter.sendMail(mailOptions);
            job.reminderSent = true;
            sent++;
          } catch (err) {
            console.error(
              "[Cron][reminder] failed to send mail for job",
              job.id,
              err
            );
          }
        }
      }
      if (sent > 0) saveJobsToFile();
      console.log(`[Cron][reminder] reminders_sent=${sent}`);
    } catch (err) {
      console.error("[Cron][reminder] error:", err);
    }
  };

  if (shouldRunCron) {
    cron.schedule(CRON_MARK, () => markExpiredAndCleanup(), { timezone: TZ });
    cron.schedule(CRON_REMINDER, () => sendExpiryReminders(), { timezone: TZ });
    console.log(
      `[Cron] Scheduled markExpired (${CRON_MARK}) and reminder (${CRON_REMINDER}) — TZ=${TZ}`
    );
  } else {
    console.log(
      "[Cron] Cron jobs not scheduled (NODE_ENV != production and CRON_RUN_IN_DEVELOPMENT != true)"
    );
  }
} catch (err) {
  console.warn("Cron setup skipped due to error:", err);
}
// -----------------------------------------------------------

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(
    `📧 Email service: ${process.env.EMAIL_USER ? "Configured" : "Not configured"
    }`
  );
  console.log(`🌐 Environment: ${process.env.NODE_ENV || "development"}`);
});

module.exports = app;
