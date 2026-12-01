#!/usr/bin/env node
/**
 * Slot-Index Migration & Duplicate Check Script
 * Usage:
 *   node scripts/syncSlotIndex.js --dry-run   # Lists duplicate active slotKeys without modifying indexes
 *   node scripts/syncSlotIndex.js             # Checks duplicates, then runs Appointment.syncIndexes()
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Appointment = require('../src/models/Appointment');

const ACTIVE_STATUSES = [
  'Pending',
  'Confirmed',
  'Staff_Accepted',
  'In Progress',
  'Completed',
  'Rescheduled',
  'Reschedule Requested'
];

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  if (!process.env.MONGO_URI) {
    console.error('ERROR: MONGO_URI environment variable is required.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log(`[syncSlotIndex] Connected to MongoDB (${isDryRun ? 'DRY RUN' : 'APPLY'})`);

  const duplicates = await Appointment.aggregate([
    { $match: { status: { $in: ACTIVE_STATUSES }, slotKeys: { $exists: true, $ne: [] } } },
    { $unwind: '$slotKeys' },
    {
      $group: {
        _id: '$slotKeys',
        count: { $sum: 1 },
        bookings: { $push: { id: '$_id', bookingId: '$bookingId', status: '$status', date: '$appointmentDate', time: '$appointmentTime' } }
      }
    },
    { $match: { count: { $gt: 1 } } }
  ]);

  if (duplicates.length > 0) {
    console.warn(`[syncSlotIndex] Found ${duplicates.length} duplicate active slotKey(s):`);
    for (const dup of duplicates) {
      console.warn(`  slotKey=${dup._id} count=${dup.count}`, JSON.stringify(dup.bookings));
    }
    if (isDryRun) {
      console.log('[syncSlotIndex] Dry run complete. Resolve duplicates before syncing unique index.');
      await mongoose.disconnect();
      process.exit(0);
    }
    console.error('[syncSlotIndex] Aborting syncIndexes() because duplicate active slotKeys exist.');
    await mongoose.disconnect();
    process.exit(1);
  }

  console.log('[syncSlotIndex] Zero duplicate active slotKeys found.');
  if (isDryRun) {
    console.log('[syncSlotIndex] Dry run complete. Safe to run without --dry-run.');
  } else {
    await Appointment.syncIndexes();
    console.log('[syncSlotIndex] Appointment.syncIndexes() completed successfully.');
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('[syncSlotIndex] Fatal error:', err);
  process.exit(1);
});
