import { TraceOSProvider } from './engine/store';
import { Desktop } from './os/Desktop';

export default function App() {
  return (
    <TraceOSProvider>
      <Desktop />
    </TraceOSProvider>
  );
}
