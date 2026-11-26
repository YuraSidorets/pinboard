import { Controls } from '@/features/controls';
import { MaterialSurface } from '@/features/materials';
import { FastenersLayer, NotesLayer } from '@/features/notes';
import { usePersistence } from '@/features/persistence';
import { StringsLayer } from '@/features/strings';
import { Viewport } from '@/features/viewport';
import { HydrationGate } from './HydrationGate';
import { ToastHost } from './ToastHost';

/**
 * Root composition. Calls usePersistence exactly once and gates the board
 * until hydration succeeds or the user continues without storage.
 */
export function App() {
  const storage = usePersistence();
  return (
    <div className="app-root">
      {storage.hydrated ? (
        <Viewport
          background={<MaterialSurface />}
          notes={<NotesLayer />}
          connections={<StringsLayer />}
          fasteners={<FastenersLayer />}
          chrome={<Controls storage={storage} />}
        />
      ) : (
        <HydrationGate storage={storage} />
      )}
      <ToastHost />
    </div>
  );
}
