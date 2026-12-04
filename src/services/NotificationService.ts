/**
 * One gentle local reminder, 24h after the last session. Rescheduled every time
 * the app goes to background and cancelled when the player comes back, so the
 * player never receives more than one.
 *
 * Permission is NOT requested on first launch (that hurts opt-in rates); main.ts
 * asks after the player's 2nd finished game, when they already like the game.
 */
import { LocalNotifications } from '@capacitor/local-notifications';
import { IS_NATIVE, PLATFORM } from '../config';

const REMINDER_ID = 4201;
const CHANNEL_ID = 'daily_board';

class NotificationServiceImpl {
  private granted = false;

  async init(): Promise<void> {
    if (!IS_NATIVE) return;
    try {
      const p = await LocalNotifications.checkPermissions();
      this.granted = p.display === 'granted';
      if (PLATFORM === 'android') {
        await LocalNotifications.createChannel({
          id: CHANNEL_ID,
          name: 'Daily board reminder',
          description: 'One reminder when your daily Neon Board is ready',
          importance: 3,
          vibration: false,
        });
      }
    } catch (e) {
      console.warn('[Notifications] init failed', e);
    }
  }

  async requestPermission(): Promise<boolean> {
    if (!IS_NATIVE) return false;
    try {
      const p = await LocalNotifications.requestPermissions();
      this.granted = p.display === 'granted';
    } catch {
      this.granted = false;
    }
    return this.granted;
  }

  async scheduleComeback(highScore: number): Promise<void> {
    if (!IS_NATIVE || !this.granted) return;
    try {
      await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }] });
      const best = highScore > 0 ? highScore.toLocaleString() : 'your';
      await LocalNotifications.schedule({
        notifications: [
          {
            id: REMINDER_ID,
            title: 'Neon Block Blast',
            body: `Your daily Neon Board is ready! Can you beat your ${best} record?`,
            schedule: { at: new Date(Date.now() + 24 * 60 * 60 * 1000), allowWhileIdle: false },
            channelId: CHANNEL_ID,
          },
        ],
      });
    } catch (e) {
      console.warn('[Notifications] schedule failed', e);
    }
  }

  async cancelComeback(): Promise<void> {
    if (!IS_NATIVE) return;
    try {
      await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }] });
    } catch {
      /* ignore */
    }
  }
}

export const NotificationService = new NotificationServiceImpl();
