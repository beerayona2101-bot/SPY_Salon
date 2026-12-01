const mongoose = require('mongoose');

const activityLogSchema = new mongoose.Schema({
  timestamp: { 
    type: Date, 
    default: Date.now 
  },
  action: { 
    type: String, 
    required: true 
  },
  details: { 
    type: String, 
    required: true 
  },
  user: { 
    type: String, 
    default: 'System Admin' 
  },
  branchId: { 
    type: String, 
    default: null 
  }
}, { timestamps: true });

activityLogSchema.index({ timestamp: -1 });
activityLogSchema.index({ action: 1 });
activityLogSchema.index({ branchId: 1 });

// Enforce append-only immutability on audit logs
const blockMutation = function (next) {
  next(new Error('Audit logs are append-only and cannot be modified or deleted.'));
};

activityLogSchema.pre('updateOne', blockMutation);
activityLogSchema.pre('updateMany', blockMutation);
activityLogSchema.pre('findOneAndUpdate', blockMutation);
activityLogSchema.pre('deleteOne', blockMutation);
activityLogSchema.pre('deleteMany', blockMutation);
activityLogSchema.pre('findOneAndDelete', blockMutation);

module.exports = mongoose.model('ActivityLog', activityLogSchema);
