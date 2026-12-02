import { AppearanceControl } from '@/components/layout/appearance-control';
import { Card } from '@/components/ui/surfaces';
import { text } from '@/config/copy';

export function Preferences() {
  return (
    <Card>
      <header className="panel-heading">
        <h2>{text.settings.appearance}</h2>
      </header>
      <div className="panel-content">
        <p className="settings-theme-help">
          System follows your device. Light and Dark apply to this browser.
        </p>
        <AppearanceControl id="settings-appearance" />
      </div>
    </Card>
  );
}
