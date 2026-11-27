import { requirePageUser } from '@/lib/pageAuth';
import TemplateManager from '@/components/checklist/TemplateManager';
import { ROLES } from '@/models/constants';

export const metadata = { title: 'Checklist management · Flight Talk' };

export default async function ChecklistTemplatesPage() {
  await requirePageUser({ roles: [ROLES.MANAGER] });
  return <TemplateManager />;
}
