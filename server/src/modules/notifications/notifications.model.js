import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    user: { 
      type: mongoose.Schema.Types.ObjectId, 
      ref: 'User', 
      required: true, 
      index: true 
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