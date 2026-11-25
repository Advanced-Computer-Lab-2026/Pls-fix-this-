import mongoose from 'mongoose';
import { NOTIFICATION_TYPES, GENERAL_NOTIFICATION_TYPE } from './notifications.rules.js';

const notificationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    // The event it is about (req 117's student events, or 'general'), so a page can group or filter
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      default: GENERAL_NOTIFICATION_TYPE,
    },
    title: { 
      type: String, 
      required: true 
    },
    message: { 
      type: String, 
      required: true 
    },
    read: { 
      type: Boolean, 
      default: false 
    }
  },
  {
    timestamps: true,
    // In a response the id is called "id", as in the rest of the API, and Mongoose's version counter is left out
    toJSON: {
      transform(doc, { _id, __v, ...notification }) {
        return { id: _id, ...notification };
      },
    },
  }
);

export const Notification = mongoose.model('Notification', notificationSchema);