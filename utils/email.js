const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: parseInt(process.env.EMAIL_PORT),
      secure: false,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });
  }
  return transporter;
}

async function sendVerificationCode(email, code, purpose) {
  const subject = purpose === 'registration'
    ? 'Verify your Delegation App account'
    : 'Password Change Verification - Delegation App';

  const message = purpose === 'registration'
    ? `Welcome to Delegation App! Your verification code is: <strong style="font-size:24px;letter-spacing:4px">${code}</strong><br><br>This code expires in 15 minutes.`
    : `Your password change verification code is: <strong style="font-size:24px;letter-spacing:4px">${code}</strong><br><br>This code expires in 15 minutes. If you did not request this, please ignore this email.`;

  const html = `
    <!DOCTYPE html>
    <html>
    <body style="font-family:Arial,sans-serif;background:#f0f2f5;margin:0;padding:20px">
      <div style="max-width:500px;margin:0 auto;background:white;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.1)">
        <div style="background:#1e3a5f;padding:30px;text-align:center">
          <h1 style="color:#f4a900;margin:0;font-size:24px">Delegation App</h1>
        </div>
        <div style="padding:30px;color:#333;line-height:1.6">
          <p>${message}</p>
          <div style="background:#f0f2f5;border-radius:8px;padding:20px;text-align:center;margin:20px 0;border:2px dashed #1e3a5f">
            <span style="font-size:36px;font-weight:bold;letter-spacing:8px;color:#1e3a5f">${code}</span>
          </div>
          <p style="color:#999;font-size:12px">Do not share this code with anyone.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await getTransporter().sendMail({
    from: process.env.EMAIL_FROM,
    to: email,
    subject,
    html,
  });
}

async function sendTicketResponse(email, delegateName, ticketNumber, response) {
  const html = `
    <!DOCTYPE html>
    <html>
    <body style="font-family:Arial,sans-serif;background:#f0f2f5;margin:0;padding:20px">
      <div style="max-width:500px;margin:0 auto;background:white;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.1)">
        <div style="background:#1e3a5f;padding:30px;text-align:center">
          <h1 style="color:#f4a900;margin:0;font-size:24px">Delegation App</h1>
        </div>
        <div style="padding:30px;color:#333;line-height:1.6">
          <p>Dear ${delegateName},</p>
          <p>Your support ticket <strong>${ticketNumber}</strong> has received a response:</p>
          <div style="background:#f0f2f5;border-radius:8px;padding:20px;margin:20px 0;border-left:4px solid #f4a900">
            <p style="margin:0">${response}</p>
          </div>
          <p>Please log in to view the full conversation.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await getTransporter().sendMail({
    from: process.env.EMAIL_FROM,
    to: email,
    subject: `Response to your ticket ${ticketNumber} - Delegation App`,
    html,
  });
}

module.exports = { sendVerificationCode, sendTicketResponse };
