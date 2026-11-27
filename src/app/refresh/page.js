import RefreshClient from './RefreshClient';
import { safeNext } from '@/lib/roles';

export const metadata = { title: 'Signing in · Flight Talk' };

export default async function RefreshPage({ searchParams }) {
  const { next } = await searchParams;
  return <RefreshClient next={safeNext(next) ?? '/'} />;
}
