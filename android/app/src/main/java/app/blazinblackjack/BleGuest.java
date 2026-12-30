package app.blazinblackjack;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.ParcelUuid;
import android.os.SystemClock;

import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** The joining side: looks for rooms, and holds the connection to the one that was picked. */
@SuppressLint("MissingPermission")
@SuppressWarnings("deprecation")
final class BleGuest {
    /** Android silently ignores an app that starts more than five searches in thirty seconds. */
    private static final int SEARCHES = 4;
    private static final long SEARCH_WINDOW = 30500;
    private static final long REPORT_EVERY = 300;

    private static final int IDLE = 0;
    private static final int CONNECT = 1;
    private static final int PACKET_SIZE = 2;
    private static final int DISCOVER = 3;
    private static final int SUBSCRIBE = 4;
    private static final int CONNECTED = 5;
    private static final int QUICK_TRIES = 3;
    private static final int BUSY_TRIES = 40;

    interface Listener {
        void found(String id, List<String> uuids, String name, String text, int signal);

        void searchFailed(int code);

        void hostUp(String id, int attempt, int room);

        void hostRoom(String id, int room);

        void hostDown(String id, int attempt, String why);

        void data(String id, byte[] bytes);

        void sent(String id, boolean ok);
    }

    private final Context context;
    private final Handler main;
    private final Listener listener;

    private boolean wanted;
    private BluetoothLeScanner scanner;
    private ScanCallback scan;
    private final ArrayDeque<Long> searches = new ArrayDeque<>();
    private final Map<String, BluetoothDevice> seen = new LinkedHashMap<>();
    private final Map<String, Long> reported = new LinkedHashMap<>();

    private BluetoothDevice target;
    private int attempt;
    private int tries;
    private int stage = IDLE;
    private int room = 20;
    private BluetoothGatt gatt;
    private BluetoothGattCharacteristic toHost;
    private byte[] writing;
    private int writeTries;

    private final Runnable search = new Runnable() {
        @Override
        public void run() {
            startSearch();
        }
    };
    private final Runnable overdue = new Runnable() {
        @Override
        public void run() {
            stageOverdue();
        }
    };
    private final Runnable again = new Runnable() {
        @Override
        public void run() {
            open();
        }
    };
    private final Runnable write = new Runnable() {
        @Override
        public void run() {
            write();
        }
    };

    BleGuest(Context context, Handler main, Listener listener) {
        this.context = context;
        this.main = main;
        this.listener = listener;
    }

    // ------------------------------------------------------------ searching

    void search(boolean on) {
        wanted = on;
        main.removeCallbacks(search);
        if (on) startSearch();
        else stopSearch();
    }

    private void startSearch() {
        if (!wanted || scan != null) return;
        long now = SystemClock.elapsedRealtime();
        while (!searches.isEmpty() && now - searches.peekFirst() > SEARCH_WINDOW) searches.removeFirst();
        if (searches.size() >= SEARCHES) {
            main.postDelayed(search, SEARCH_WINDOW - (now - searches.peekFirst()) + 100);
            return;
        }
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        scanner = adapter == null ? null : adapter.getBluetoothLeScanner();
        if (scanner == null) {
            main.postDelayed(search, 2000); // Bluetooth is off; look again shortly
            return;
        }
        searches.addLast(now);
        final ScanCallback mine = new ScanCallback() {
            @Override
            public void onScanResult(int type, final ScanResult result) {
                deliver(this, result);
            }

            @Override
            public void onBatchScanResults(List<ScanResult> results) {
                for (ScanResult r : results) deliver(this, r);
            }

            @Override
            public void onScanFailed(final int code) {
                final ScanCallback me = this;
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        if (scan != me) return;
                        scan = null;
                        listener.searchFailed(code);
                        if (wanted) main.postDelayed(search, 2000);
                    }
                });
            }
        };
        scan = mine;
        ScanSettings settings = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).setReportDelay(0).build();
        scanner.startScan(null, settings, mine);
    }

    private void stopSearch() {
        ScanCallback mine = scan;
        scan = null;
        if (mine == null || scanner == null) return;
        try {
            scanner.stopScan(mine);
        } catch (RuntimeException e) {
            // Bluetooth was switched off, which ends the search anyway.
        }
    }

    private void deliver(final ScanCallback from, final ScanResult result) {
        ScanRecord record = result.getScanRecord();
        List<ParcelUuid> ids = record == null ? null : record.getServiceUuids();
        if (ids == null) return;
        boolean ours = false;
        final ArrayList<String> uuids = new ArrayList<>();
        for (ParcelUuid p : ids) {
            String u = p.getUuid().toString().toLowerCase(Locale.US);
            uuids.add(u);
            if (u.startsWith(BleIds.ROOM_MARK)) ours = true;
        }
        if (!ours) return;
        byte[] extra = record.getManufacturerSpecificData(BleIds.COMPANY);
        final String text = extra == null ? null : new String(extra, StandardCharsets.UTF_8);
        final String name = record.getDeviceName();
        main.post(new Runnable() {
            @Override
            public void run() {
                if (scan != from) return;
                BluetoothDevice device = result.getDevice();
                String id = device.getAddress();
                long now = SystemClock.elapsedRealtime();
                Long last = reported.get(id);
                if (last != null && now - last < REPORT_EVERY) return;
                reported.put(id, now);
                seen.put(id, device);
                trim(reported);
                trim(seen);
                listener.found(id, uuids, name, text, result.getRssi());
            }
        });
    }

    private static <T> void trim(Map<String, T> map) {
        while (map.size() > 200) map.remove(map.keySet().iterator().next());
    }

    // ------------------------------------------------------------ connecting

    /** Connect to a room that was found. `number` comes back with every answer about this attempt. */
    void connect(String id, int number) {
        hangUp();
        attempt = number;
        tries = 0;
        // Use the device object from the search: it knows what kind of address this is.
        BluetoothDevice device = seen.get(id);
        if (device == null) {
            listener.hostDown(id, number, "unknown");
            return;
        }
        target = device;
        open();
    }

    private void open() {
        if (target == null) return;
        tries++;
        room = 20;
        enter(CONNECT, 9000);
        gatt = target.connectGatt(context, false, new Callback(), BluetoothDevice.TRANSPORT_LE);
        if (gatt == null) fail("connect", true);
    }

    private void enter(int next, long allowed) {
        stage = next;
        main.removeCallbacks(overdue);
        if (allowed > 0) main.postDelayed(overdue, allowed);
    }

    private void stageOverdue() {
        if (stage == PACKET_SIZE) discover(); // no answer about packet size: carry on with small ones
        else fail("timeout", stage != CONNECT);
    }

    /** Android's "error 133" often clears on a second try, so quick failures get a few. */
    private void fail(String why, boolean retry) {
        BluetoothDevice device = target;
        if (gatt != null && (stage == DISCOVER || stage == SUBSCRIBE)) forgetServices(gatt);
        close();
        if (device == null) return;
        if (retry && tries < QUICK_TRIES) {
            target = device;
            main.postDelayed(again, 350L * tries);
            return;
        }
        listener.hostDown(device.getAddress(), attempt, why);
    }

    /**
     * Android remembers what a phone offered last time, which is wrong once its host has closed one
     * room and opened another. This makes the next try look afresh, on phones that allow it.
     */
    private static void forgetServices(BluetoothGatt g) {
        try {
            g.getClass().getMethod("refresh").invoke(g);
        } catch (ReflectiveOperationException | RuntimeException e) {
            // Not available here; the next try just goes ahead without it.
        }
    }

    private void close() {
        main.removeCallbacks(overdue);
        main.removeCallbacks(again);
        main.removeCallbacks(write);
        final BluetoothGatt old = gatt;
        gatt = null;
        toHost = null;
        target = null;
        writing = null;
        stage = IDLE;
        if (old == null) return;
        try {
            old.disconnect();
            // Closing in the same breath can lose the disconnect on some phones.
            main.postDelayed(new Runnable() {
                @Override
                public void run() {
                    old.close();
                }
            }, 250);
        } catch (RuntimeException e) {
            old.close();
        }
    }

    void hangUp() {
        close();
    }

    boolean isTarget(String id) {
        return target != null && target.getAddress().equals(id);
    }

    void bluetoothOff() {
        scan = null;
        scanner = null;
        BluetoothDevice device = target;
        close();
        if (device != null) listener.hostDown(device.getAddress(), attempt, "off");
    }

    private void discover() {
        enter(DISCOVER, 9000);
        if (!gatt.discoverServices()) fail("discover", true);
    }

    private void subscribe() {
        BluetoothGattService service = gatt.getService(BleIds.SERVICE);
        BluetoothGattCharacteristic fromHost = service == null ? null : service.getCharacteristic(BleIds.TO_GUEST);
        toHost = service == null ? null : service.getCharacteristic(BleIds.TO_HOST);
        BluetoothGattDescriptor sw = fromHost == null ? null : fromHost.getDescriptor(BleIds.SWITCH);
        if (toHost == null || sw == null) {
            fail("service", true);
            return;
        }
        toHost.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
        enter(SUBSCRIBE, 6000);
        boolean ok = gatt.setCharacteristicNotification(fromHost, true);
        if (ok && Build.VERSION.SDK_INT >= 33) {
            ok = gatt.writeDescriptor(sw, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == 0;
        } else if (ok) {
            sw.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
            ok = gatt.writeDescriptor(sw);
        }
        if (!ok) fail("subscribe", true);
    }

    // ------------------------------------------------------------ talking

    void send(byte[] bytes) {
        writing = bytes;
        writeTries = 0;
        write();
    }

    private void write() {
        if (writing == null) return;
        if (stage != CONNECTED || gatt == null || toHost == null) {
            wrote(false);
            return;
        }
        boolean accepted;
        if (Build.VERSION.SDK_INT >= 33) {
            accepted = gatt.writeCharacteristic(toHost, writing, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == 0;
        } else {
            toHost.setValue(writing);
            accepted = gatt.writeCharacteristic(toHost);
        }
        if (accepted) return; // onCharacteristicWrite will follow
        if (++writeTries < BUSY_TRIES) main.postDelayed(write, 25);
        else wrote(false);
    }

    private void wrote(boolean ok) {
        if (writing == null) return;
        writing = null;
        main.removeCallbacks(write);
        if (target != null) listener.sent(target.getAddress(), ok);
    }

    /** Android calls these on its own threads. Anything from a connection we have moved on from is ignored. */
    private final class Callback extends BluetoothGattCallback {
        private void run(final BluetoothGatt g, final Runnable r) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (g == gatt) r.run();
                }
            });
        }

        @Override
        public void onConnectionStateChange(final BluetoothGatt g, final int status, final int state) {
            run(g, new Runnable() {
                @Override
                public void run() {
                    if (state == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                        if (stage != CONNECT) return;
                        enter(PACKET_SIZE, 2500);
                        if (!g.requestMtu(517)) discover();
                    } else if (state == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                        if (stage == CONNECTED) fail("lost", false);
                        else fail("status " + status, true);
                    }
                }
            });
        }

        @Override
        public void onMtuChanged(BluetoothGatt g, final int mtu, final int status) {
            run(g, new Runnable() {
                @Override
                public void run() {
                    if (status == BluetoothGatt.GATT_SUCCESS) room = BleIds.room(mtu);
                    if (stage == PACKET_SIZE) discover();
                    else if (stage == CONNECTED) listener.hostRoom(target.getAddress(), room);
                }
            });
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt g, final int status) {
            run(g, new Runnable() {
                @Override
                public void run() {
                    if (stage != DISCOVER) return;
                    if (status == BluetoothGatt.GATT_SUCCESS) subscribe();
                    else fail("discover " + status, true);
                }
            });
        }

        @Override
        public void onDescriptorWrite(final BluetoothGatt g, BluetoothGattDescriptor d, final int status) {
            run(g, new Runnable() {
                @Override
                public void run() {
                    if (stage != SUBSCRIBE) return;
                    if (status != BluetoothGatt.GATT_SUCCESS) {
                        fail("subscribe " + status, true);
                        return;
                    }
                    enter(CONNECTED, 0);
                    g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH);
                    listener.hostUp(target.getAddress(), attempt, room);
                }
            });
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, final int status) {
            run(g, new Runnable() {
                @Override
                public void run() {
                    wrote(status == BluetoothGatt.GATT_SUCCESS);
                }
            });
        }

        // Android 12 and older. The value has to be copied before this method returns.
        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            if (Build.VERSION.SDK_INT < 33) arrived(g, c, c.getValue());
        }

        // Android 13 and newer.
        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value) {
            arrived(g, c, value);
        }

        private void arrived(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value) {
            if (value == null || !BleIds.TO_GUEST.equals(c.getUuid())) return;
            final byte[] bytes = value.clone();
            run(g, new Runnable() {
                @Override
                public void run() {
                    if (stage == CONNECTED) listener.data(target.getAddress(), bytes);
                }
            });
        }
    }
}
