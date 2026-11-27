import mongoose from 'mongoose';

const { Schema } = mongoose;

const checklistTemplateSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, default: '', maxlength: 500 },
    sortOrder: { type: Number, required: true, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { collection: 'checklistTemplates', timestamps: true },
);

checklistTemplateSchema.index({ isActive: 1, sortOrder: 1 });

export default mongoose.models.ChecklistTemplate ||
  mongoose.model('ChecklistTemplate', checklistTemplateSchema);
