package app.blazinblackjack;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.AdvertisingSet;
import android.bluetooth.le.AdvertisingSetCallback;
import android.bluetooth.le.AdvertisingSetParameters;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.os.Build;
import android.os.Handler;
import android.os.ParcelUuid;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** Announces a room to nearby phones. All calls are made on the main thread. */
@SuppressLint("MissingPermission")
abstract class Advert {
    interface Result {
        void announced(boolean ok, int code);
    }

    static Advert create(BluetoothLeAdvertiser advertiser, Handler main, Result result) {
        return Build.VERSION.SDK_INT >= 26 ? new Live(advertiser, main, result) : new Classic(advertiser, main, result);
    }

    abstract void show(String uuid, String tail);

    /** Some phones stop announcing when a guest connects; turn it back on. */
    abstract void refresh();

    abstract void stop();

    static AdvertiseData identity(String uuid) {
        return new AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false)
                .addServiceUuid(new ParcelUuid(UUID.fromString(uuid))).build();
    }

    static AdvertiseData text(String tail) {
        AdvertiseData.Builder b = new AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false);
        if (tail != null && !tail.isEmpty()) b.addManufacturerData(BleIds.COMPANY, tail.getBytes(StandardCharsets.UTF_8));
        return b.build();
    }

    /** Android 8 and later: the contents change in place, so the phone keeps one address throughout. */
    @TargetApi(26)
    static final class Live extends Advert {
        private final BluetoothLeAdvertiser advertiser;
        private final Handler main;
        private final Result result;
        private AdvertisingSet set;
        private boolean starting;
        private boolean changed;
        private boolean stopped;
        private String uuid;
        private String tail;

        private final AdvertisingSetCallback callback = new AdvertisingSetCallback() {
            @Override
            public void onAdvertisingSetStarted(AdvertisingSet started, int txPower, int status) {
                starting = false;
                if (stopped) return;
                if (status != AdvertisingSetCallback.ADVERTISE_SUCCESS || started == null) {
                    result.announced(false, status);
                    return;
                }
                set = started;
                result.announced(true, 0);
                if (changed) {
                    changed = false;
                    show(uuid, tail);
                }
            }
        };

        Live(BluetoothLeAdvertiser advertiser, Handler main, Result result) {
            this.advertiser = advertiser;
            this.main = main;
            this.result = result;
        }

        @Override
        void show(String newUuid, String newTail) {
            uuid = newUuid;
            tail = newTail;
            if (set != null) {
                set.setAdvertisingData(identity(uuid));
                set.setScanResponseData(text(tail));
                return;
            }
            if (starting) {
                changed = true;
                return;
            }
            starting = true;
            AdvertisingSetParameters p = new AdvertisingSetParameters.Builder()
                    .setLegacyMode(true).setConnectable(true).setScannable(true)
                    .setInterval(AdvertisingSetParameters.INTERVAL_LOW)
                    .setTxPowerLevel(AdvertisingSetParameters.TX_POWER_HIGH).build();
            advertiser.startAdvertisingSet(p, identity(uuid), text(tail), null, null, callback, main);
        }

        @Override
        void refresh() {
            if (set != null) set.enableAdvertising(true, 0, 0);
        }

        @Override
        void stop() {
            stopped = true;
            set = null;
            advertiser.stopAdvertisingSet(callback);
        }
    }

    /** Android 7: every change means stopping and starting again, under a new address. */
    static final class Classic extends Advert {
        private final BluetoothLeAdvertiser advertiser;
        private final Handler main;
        private final Result result;
        private AdvertiseCallback current;
        private String uuid;
        private String tail;

        Classic(BluetoothLeAdvertiser advertiser, Handler main, Result result) {
            this.advertiser = advertiser;
            this.main = main;
            this.result = result;
        }

        @Override
        void show(String newUuid, String newTail) {
            uuid = newUuid;
            tail = newTail;
            stop();
            final AdvertiseCallback mine = new AdvertiseCallback() {
                @Override
                public void onStartSuccess(AdvertiseSettings settings) {
                    tell(this, true, 0);
                }

                @Override
                public void onStartFailure(int code) {
                    tell(this, false, code);
                }
            };
            current = mine;
            AdvertiseSettings s = new AdvertiseSettings.Builder()
                    .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                    .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
                    .setConnectable(true).setTimeout(0).build();
            advertiser.startAdvertising(s, identity(uuid), text(tail), mine);
        }

        private void tell(final AdvertiseCallback from, final boolean ok, final int code) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (from == current) result.announced(ok, code);
                }
            });
        }

        @Override
        void refresh() {
            if (uuid != null) show(uuid, tail);
        }

        @Override
        void stop() {
            if (current == null) return;
            advertiser.stopAdvertising(current);
            current = null;
        }
    }
}
