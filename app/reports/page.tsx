import { liveDemo } from '@/lib/survey-visitor';
import Reports from './Reports';

export const dynamic = 'force-dynamic';

export default function ReportPage() {
  return <Reports live={liveDemo()} />;
}
