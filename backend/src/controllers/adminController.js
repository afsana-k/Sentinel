const User = require('../models/User');
const File = require('../models/File');
const LoginHistory = require('../models/LoginHistory');

exports.listUsers = async (req, res) => {
  try {
    const users = await User.find()
      .select('-password -resetPasswordToken -resetPasswordExpires')
      .sort({ createdAt: -1 });

    const enriched = await Promise.all(
      users.map(async (u) => {
        const scanCount = await File.countDocuments({ userId: u._id });
        const lastScan = await File.findOne({ userId: u._id })
          .sort({ createdAt: -1 })
          .select('createdAt');

        const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);
        const isActuallyOnline = u.isOnline && u.lastSeenAt && u.lastSeenAt > fifteenMinAgo;

        return {
          id: u._id,
          name: u.name,
          email: u.email,
          role: u.role,
          organization: u.organization,
          status: u.status,
          createdAt: u.createdAt,
          lastLogin: u.lastLogin,
          lastLoginIp: u.lastLoginIp,
          lastLoginDevice: u.lastLoginDevice,
          currentLogin: u.currentLogin,
          currentLoginIp: u.currentLoginIp,
          isOnline: isActuallyOnline,
          lastSeenAt: u.lastSeenAt,
          scanCount,
          lastScanAt: lastScan?.createdAt || null,
        };
      })
    );

    res.json(enriched);
  } catch (error) {
    console.error('List users error:', error);
    res.status(500).json({ message: 'Failed to list users' });
  }
};

exports.getUserDetail = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select(
      '-password -resetPasswordToken -resetPasswordExpires'
    );
    if (!user) return res.status(404).json({ message: 'User not found' });

    const scans = await File.find({ userId: user._id })
      .select(
        'caseId fileHash fileType fileSize scanType verdict confidence createdAt completedAt'
      )
      .sort({ createdAt: -1 })
      .limit(200);

    const loginHistory = await LoginHistory.find({ userId: user._id })
      .sort({ timestamp: -1 })
      .limit(100);

    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organization: user.organization,
        status: user.status,
        createdAt: user.createdAt,
        isOnline: user.isOnline,
        lastSeenAt: user.lastSeenAt,
        lastLogin: user.lastLogin,
        lastLoginIp: user.lastLoginIp,
        lastLoginDevice: user.lastLoginDevice,
        currentLogin: user.currentLogin,
        currentLoginIp: user.currentLoginIp,
      },
      scans: scans.map((s) => ({
        caseId: s.caseId,
        sha256: s.fileHash,
        fileType: s.fileType,
        fileSize: s.fileSize,
        scanType: s.scanType,
        verdict: s.verdict,
        confidence: s.confidence,
        createdAt: s.createdAt,
        completedAt: s.completedAt,
      })),
      loginHistory,
    });
  } catch (error) {
    console.error('User detail error:', error);
    res.status(500).json({ message: 'Failed to get user detail' });
  }
};

exports.getAllLoginActivity = async (req, res) => {
  try {
    const { limit = 100, action, status, userId } = req.query;
    const filter = {};
    if (action) filter.action = action;
    if (status) filter.status = status;
    if (userId) filter.userId = userId;

    const history = await LoginHistory.find(filter)
      .sort({ timestamp: -1 })
      .limit(parseInt(limit));

    res.json(history);
  } catch (error) {
    console.error('Login activity error:', error);
    res.status(500).json({ message: 'Failed to get login activity' });
  }
};

exports.getPlatformStats = async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const activeUsers = await User.countDocuments({ status: 'active' });
    const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);
    const onlineNow = await User.countDocuments({
      isOnline: true,
      lastSeenAt: { $gte: fifteenMinAgo },
    });
    const totalScans = await File.countDocuments();
    const totalLogins = await LoginHistory.countDocuments({ action: 'login', status: 'success' });
    const failedLogins = await LoginHistory.countDocuments({ action: 'failed_login' });

    const verdicts = await File.aggregate([
      { $group: { _id: '$verdict', count: { $sum: 1 } } },
    ]);

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentScans = await File.countDocuments({ createdAt: { $gte: oneDayAgo } });
    const recentLogins = await LoginHistory.countDocuments({
      action: 'login',
      status: 'success',
      timestamp: { $gte: oneDayAgo },
    });

    res.json({
      totalUsers,
      activeUsers,
      onlineNow,
      totalScans,
      totalLogins,
      failedLogins,
      recentScans,
      recentLogins,
      verdicts: verdicts.reduce((acc, v) => ({ ...acc, [v._id]: v.count }), {}),
    });
  } catch (error) {
    console.error('Platform stats error:', error);
    res.status(500).json({ message: 'Failed to get stats' });
  }
};

exports.updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    if (!['admin', 'analyst', 'viewer'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role' });
    }
    if (req.params.id === req.user.id.toString()) {
      return res.status(400).json({ message: 'You cannot change your own role' });
    }

    const user = await User.findByIdAndUpdate(req.params.id, { role }, { new: true }).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    res.json({ message: 'Role updated', user: { id: user._id, email: user.email, role: user.role } });
  } catch (error) {
    console.error('Update role error:', error);
    res.status(500).json({ message: 'Failed to update role' });
  }
};

exports.updateUserStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['active', 'suspended', 'deleted'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    if (req.params.id === req.user.id.toString()) {
      return res.status(400).json({ message: 'You cannot change your own status' });
    }

    const user = await User.findByIdAndUpdate(req.params.id, { status }, { new: true }).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    res.json({ message: 'Status updated', user: { id: user._id, email: user.email, status: user.status } });
  } catch (error) {
    console.error('Update status error:', error);
    res.status(500).json({ message: 'Failed to update status' });
  }
};