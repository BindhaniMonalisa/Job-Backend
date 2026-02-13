const express = require('express')
const multer = require('multer')
const nodemailer = require('nodemailer')
const path = require('path')
const fs = require('fs')
const router = express.Router()

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadsDir = path.join(__dirname, '../uploads')
    // Create uploads directory if it doesn't exist
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true })
    }
    cb(null, uploadsDir)
  },
  filename: (req, file, cb) => {
    // Generate unique filename with timestamp
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9)
    cb(null, 'resume-' + uniqueSuffix + path.extname(file.originalname))
  }
})

// File filter for resumes
const fileFilter = (req, file, cb) => {
  const allowedTypes = ['.pdf', '.doc', '.docx']
  const fileExt = path.extname(file.originalname).toLowerCase()
  
  if (allowedTypes.includes(fileExt)) {
    cb(null, true)
  } else {
    cb(new Error('Only PDF, DOC, and DOCX files are allowed'), false)
  }
}

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  },
  fileFilter: fileFilter
})

// Configure nodemailer transporter
const createTransporter = () => {
  return nodemailer.createTransporter({
    service: 'gmail',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS
    }
  })
}

/**
 * POST /api/apply - Handle job application with resume upload
 * Accepts multipart form data with resume file and applicant information
 */
router.post('/', upload.single('resume'), async (req, res) => {
  try {
    const { name, email, jobId } = req.body
    const resumeFile = req.file

    // Validate required fields
    if (!name || !email || !jobId) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, and job ID are required'
      })
    }

    if (!resumeFile) {
      return res.status(400).json({
        success: false,
        message: 'Resume file is required'
      })
    }

    // Get job details (in a real app, you'd fetch this from database)
    const jobs = require('./jobs').jobs
    const job = jobs.find(j => j.id === jobId)
    
    if (!job) {
      // Clean up uploaded file if job not found
      fs.unlinkSync(resumeFile.path)
      return res.status(404).json({
        success: false,
        message: 'Job not found'
      })
    }

    // Send email with resume attachment
    if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
      const transporter = createTransporter()
      
      const mailOptions = {
        from: process.env.EMAIL_USER,
        to: process.env.ADMIN_EMAIL || 'admin@talentbridge.com',
        subject: `New Job Application: ${job.title}`,
        html: `
          <h2>New Job Application Received</h2>
          <h3>Position: ${job.title}</h3>
          <p><strong>Applicant Name:</strong> ${name}</p>
          <p><strong>Applicant Email:</strong> ${email}</p>
          <p><strong>Applied On:</strong> ${new Date().toLocaleDateString()}</p>
          <br>
          <p>Please find the resume attached to this email.</p>
          <hr>
          <p><em>This is an automated message from TalentBridge Recruiter System</em></p>
        `,
        attachments: [
          {
            filename: resumeFile.originalname,
            path: resumeFile.path
          }
        ]
      }

      await transporter.sendMail(mailOptions)
      console.log(`Application email sent for job: ${job.title}`)
    } else {
      console.warn('Email credentials not configured. Application saved locally.')
      // In demo mode, just log the application
      console.log('Job Application:', {
        job: job.title,
        applicant: name,
        email: email,
        resume: resumeFile.filename
      })
    }

    // In production, you might want to store application in database here

    res.json({
      success: true,
      message: 'Application submitted successfully! We will contact you soon.'
    })

  } catch (error) {
    console.error('Application submission error:', error)
    
    // Clean up uploaded file on error
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path)
    }

    res.status(500).json({
      success: false,
      message: 'Failed to submit application. Please try again.'
    })
  }
})

module.exports = router