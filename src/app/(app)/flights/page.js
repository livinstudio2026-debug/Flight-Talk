import { requirePageUser } from '@/lib/pageAuth';
import FlightManager from '@/components/flights/FlightManager';
import { ROLES } from '@/models/constants';

export const metadata = { title: 'Flight management · Flight Talk' };

export default async function FlightsPage() {
  await requirePageUser({ roles: [ROLES.MANAGER, ROLES.SUPERVISOR] });
  return <FlightManager />;
}
