// reset-password.js
// Usage: node reset-password.js <email> <newpassword>

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const [,, email, newPassword] = process.argv;

if (!email || !newPassword) {
  console.log('Usage: node reset-password.js <email> <newpassword>');
  process.exit(1);
}

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB');

    const User = require('./src/models/User');
    const user = await User.findOne({ email });

    if (!user) {
      console.log(`❌ No user found with email: ${email}`);
      process.exit(1);
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    await user.save();

    console.log(`✅ Password updated for ${email}`);
    console.log(`   New password: ${newPassword}`);
    console.log('\nYou can now log in at http://localhost:5173/login');
    process.exit(0);
  } catch (err) {
    console.error('❌ Error:', err.message);
    process.exit(1);
  }
})();