package app.blazinblackjack;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.content.Context;
import android.os.Build;
import android.os.Handler;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/**
 * The host's side: announces the room and runs the small server that guests connect to.
 * Android calls back on its own threads; everything here is moved to the main thread first.
 */
@SuppressLint("MissingPermission")
@SuppressWarnings("deprecation")
final class BleHost implements Advert.Result {
    private static final long SERVICE_WAIT = 3000;
    private static final long NOTIFY_WAIT = 1500;
    private static final long BUSY_WAIT = 25;
    private static final int BUSY_TRIES = 40;

    /** What the host tells the rest of the app. */
    interface Listener {
        void hosting(boolean ok, String why);

        void guestUp(String id, int room);

        void guestRoom(String id, int room);

        void guestDown(String id);

        void data(String id, byte[] bytes);

        void sent(String id, boolean ok);
    }

    private static final class Packet {
        final String id;
        final byte[] bytes;
        int tries;

        Packet(String id, byte[] bytes) {
            this.id = id;
            this.bytes = bytes;
        }
    }

    private final Context context;
    private final Handler main;
    private final Listener listener;
    private final Map<String, BluetoothDevice> guests = new HashMap<>();
    private final Map<String, Integer> packetSizes = new HashMap<>();
    private final ArrayDeque<Packet> queue = new ArrayDeque<>();
    private volatile BluetoothGattServer server;
    private Callback callback; // the one belonging to `server`; older ones are ignored
    private BluetoothGattCharacteristic toGuest;
    private Advert advert;
    private boolean ready;
    private String uuid;
    private String tail;
    private Packet sending;

    private final Runnable serviceOverdue = new Runnable() {
        @Override
        public void run() {
            serviceReady();
        }
    };
    private final Runnable notifyOverdue = new Runnable() {
        @Override
        public void run() {
            finished(true);
        }
    };
    private final Runnable pump = new Runnable() {
        @Override
        public void run() {
            pump();
        }
    };
    private final Runnable refresh = new Runnable() {
        @Override
        public void run() {
            if (advert != null) advert.refresh();
        }
    };

    BleHost(Context context, Handler main, Listener listener) {
        this.context = context;
        this.main = main;
        this.listener = listener;
    }

    boolean isOpen() {
        return server != null;
    }

    boolean hasGuest(String id) {
        return guests.containsKey(id);
    }

    /** Open the room, or change what is announced about it. */
    void announce(BluetoothManager manager, String newUuid, String newTail) {
        uuid = newUuid;
        tail = newTail;
        if (server == null) open(manager);
        else if (ready) show();
    }

    private void open(BluetoothManager manager) {
        ready = false;
        callback = new Callback();
        BluetoothGattServer s = manager.openGattServer(context, callback);
        if (s == null) {
            listener.hosting(false, "server");
            return;
        }
        server = s;
        BluetoothGattService service = new BluetoothGattService(BleIds.SERVICE, BluetoothGattService.SERVICE_TYPE_PRIMARY);
        service.addCharacteristic(new BluetoothGattCharacteristic(BleIds.TO_HOST,
                BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE,
                BluetoothGattCharacteristic.PERMISSION_WRITE));
        toGuest = new BluetoothGattCharacteristic(BleIds.TO_GUEST,
                BluetoothGattCharacteristic.PROPERTY_NOTIFY, BluetoothGattCharacteristic.PERMISSION_READ);
        toGuest.addDescriptor(new BluetoothGattDescriptor(BleIds.SWITCH,
                BluetoothGattDescriptor.PERMISSION_READ | BluetoothGattDescriptor.PERMISSION_WRITE));
        service.addCharacteristic(toGuest);
        if (!s.addService(service)) {
            close();
            listener.hosting(false, "service");
            return;
        }
        main.postDelayed(serviceOverdue, SERVICE_WAIT);
    }

    private void serviceReady() {
        main.removeCallbacks(serviceOverdue);
        if (server == null || ready) return;
        ready = true;
        show();
    }

    private void show() {
        if (advert == null) {
            BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
            BluetoothLeAdvertiser advertiser = adapter == null ? null : adapter.getBluetoothLeAdvertiser();
            if (advertiser == null) {
                listener.hosting(false, "noadvert");
                return;
            }
            advert = Advert.create(advertiser, main, this);
        }
        advert.show(uuid, tail);
    }

    @Override
    public void announced(boolean ok, int code) {
        if (server == null) return;
        if (!ok) advert = null; // start afresh next time
        // 5 is ADVERTISE_FAILED_FEATURE_UNSUPPORTED: this phone's Bluetooth can't announce anything.
        listener.hosting(ok, ok ? "" : code == 5 ? "noadvert" : "advert " + code);
    }

    /** One packet to one guest. The answer comes back through Listener.sent. */
    void send(String id, byte[] bytes) {
        queue.add(new Packet(id, bytes));
        pump();
    }

    // Android allows one notification in flight, so packets for all guests share a single queue.
    private void pump() {
        if (sending != null) return;
        Packet p = queue.poll();
        if (p == null) return;
        BluetoothDevice device = guests.get(p.id);
        BluetoothGattServer s = server;
        if (device == null || s == null) {
            listener.sent(p.id, false);
            main.post(pump);
            return;
        }
        boolean accepted;
        if (Build.VERSION.SDK_INT >= 33) {
            accepted = s.notifyCharacteristicChanged(device, toGuest, false, p.bytes) == 0; // BluetoothStatusCodes.SUCCESS
        } else {
            toGuest.setValue(p.bytes);
            accepted = s.notifyCharacteristicChanged(device, toGuest, false);
        }
        if (accepted) {
            sending = p;
            main.postDelayed(notifyOverdue, NOTIFY_WAIT);
        } else if (++p.tries < BUSY_TRIES) {
            queue.addFirst(p);
            main.removeCallbacks(pump);
            main.postDelayed(pump, BUSY_WAIT);
        } else {
            listener.sent(p.id, false);
            main.post(pump);
        }
    }

    private void finished(boolean ok) {
        main.removeCallbacks(notifyOverdue);
        Packet p = sending;
        sending = null;
        if (p != null) listener.sent(p.id, ok);
        pump();
    }

    /** Hang up on one guest. */
    void drop(String id) {
        BluetoothDevice device = guests.remove(id);
        BluetoothGattServer s = server;
        if (device != null && s != null) s.cancelConnection(device);
        if (sending != null && sending.id.equals(id)) finished(false);
    }

    /** Close the room and hang up on everyone. */
    void close() {
        main.removeCallbacks(serviceOverdue);
        main.removeCallbacks(notifyOverdue);
        main.removeCallbacks(pump);
        main.removeCallbacks(refresh);
        BluetoothGattServer s = server;
        server = null;
        callback = null;
        ready = false;
        sending = null;
        queue.clear();
        try {
            if (advert != null) advert.stop();
        } catch (RuntimeException e) {
            // Bluetooth was already switched off, which stops it anyway.
        }
        advert = null;
        if (s != null) {
            try {
                for (BluetoothDevice d : guests.values()) s.cancelConnection(d);
                s.clearServices();
                s.close();
            } catch (RuntimeException e) {
                // As above.
            }
        }
        guests.clear();
        packetSizes.clear();
    }

    /** Bluetooth went off: tell the game every guest is gone, then forget everything. */
    void bluetoothOff() {
        ArrayList<String> ids = new ArrayList<>(guests.keySet());
        close();
        for (String id : ids) listener.guestDown(id);
    }

    private void guestListening(BluetoothDevice device) {
        if (server == null) return;
        String id = device.getAddress();
        guests.put(id, device);
        // The guest made this connection, so Android doesn't yet know that we use it too. Without this
        // it may let the connection lapse, and cancelConnection would do nothing.
        server.connect(device, false);
        Integer mtu = packetSizes.get(id);
        listener.guestUp(id, BleIds.room(mtu == null ? 23 : mtu));
        main.removeCallbacks(refresh);
        main.postDelayed(refresh, 400);
    }

    private void guestGone(String id) {
        packetSizes.remove(id);
        if (guests.remove(id) == null) return;
        if (sending != null && sending.id.equals(id)) finished(false);
        listener.guestDown(id);
    }

    private final class Callback extends BluetoothGattServerCallback {
        private boolean stale() {
            return callback != this;
        }

        private void answer(BluetoothDevice device, int request, int status, int offset, byte[] value) {
            BluetoothGattServer s = server;
            if (s != null) s.sendResponse(device, request, status, offset, value);
        }

        @Override
        public void onServiceAdded(final int status, BluetoothGattService service) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (stale()) return;
                    if (status == BluetoothGatt.GATT_SUCCESS) {
                        serviceReady();
                    } else {
                        close();
                        listener.hosting(false, "service");
                    }
                }
            });
        }

        @Override
        public void onConnectionStateChange(final BluetoothDevice device, int status, final int state) {
            if (state != BluetoothProfile.STATE_DISCONNECTED) return; // a guest counts once it starts listening
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (!stale()) guestGone(device.getAddress());
                }
            });
        }

        @Override
        public void onMtuChanged(final BluetoothDevice device, final int mtu) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (stale()) return;
                    String id = device.getAddress();
                    packetSizes.put(id, mtu);
                    if (guests.containsKey(id)) listener.guestRoom(id, BleIds.room(mtu));
                }
            });
        }

        @Override
        public void onCharacteristicReadRequest(BluetoothDevice device, int request, int offset, BluetoothGattCharacteristic c) {
            answer(device, request, BluetoothGatt.GATT_READ_NOT_PERMITTED, offset, null);
        }

        @Override
        public void onCharacteristicWriteRequest(final BluetoothDevice device, int request, BluetoothGattCharacteristic c,
                boolean prepared, boolean wantsAnswer, int offset, byte[] value) {
            boolean ours = BleIds.TO_HOST.equals(c.getUuid()) && !prepared && offset == 0 && value != null;
            if (wantsAnswer) answer(device, request, ours ? BluetoothGatt.GATT_SUCCESS : BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED, offset, value);
            if (!ours) return;
            final byte[] bytes = value.clone();
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (!stale() && guests.containsKey(device.getAddress())) listener.data(device.getAddress(), bytes);
                }
            });
        }

        @Override
        public void onExecuteWrite(BluetoothDevice device, int request, boolean execute) {
            answer(device, request, BluetoothGatt.GATT_SUCCESS, 0, null);
        }

        @Override
        public void onDescriptorReadRequest(BluetoothDevice device, int request, int offset, BluetoothGattDescriptor d) {
            answer(device, request, BluetoothGatt.GATT_SUCCESS, offset, BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE);
        }

        @Override
        public void onDescriptorWriteRequest(final BluetoothDevice device, int request, BluetoothGattDescriptor d,
                boolean prepared, boolean wantsAnswer, int offset, byte[] value) {
            if (wantsAnswer) answer(device, request, BluetoothGatt.GATT_SUCCESS, offset, value);
            if (!BleIds.SWITCH.equals(d.getUuid()) || value == null || value.length == 0) return;
            final boolean on = value[0] != 0;
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (stale()) return;
                    if (on) guestListening(device);
                    else guestGone(device.getAddress());
                }
            });
        }

        @Override
        public void onNotificationSent(final BluetoothDevice device, final int status) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (!stale() && sending != null && sending.id.equals(device.getAddress())) finished(status == BluetoothGatt.GATT_SUCCESS);
                }
            });
        }
    }
}
