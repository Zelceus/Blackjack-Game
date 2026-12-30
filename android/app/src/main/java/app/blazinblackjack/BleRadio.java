package app.blazinblackjack;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/**
 * The phone's half of web/src/net/radio.js: takes the game's Bluetooth commands and reports back
 * events, both as small JSON objects. Used on the main thread only.
 */
final class BleRadio implements BleHost.Listener, BleGuest.Listener {
    interface Out {
        void event(JSONObject event);
    }

    static final String HOST = "host";
    static final String JOIN = "join";

    private final Context context;
    private final Out out;
    private final BluetoothManager manager;
    private final BleHost host;
    private final BleGuest guest;
    private String role;

    BleRadio(Context context, Handler main, Out out) {
        this.context = context;
        this.out = out;
        manager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
        host = new BleHost(context, main, this);
        guest = new BleGuest(context, main, this);
    }

    /** What Android wants the player to agree to before Bluetooth can be used. */
    static String[] permissions(String role) {
        if (Build.VERSION.SDK_INT >= 31) {
            return new String[] {Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT};
        }
        // Up to Android 11 only searching needs one, and it is called "location".
        return JOIN.equals(role) ? new String[] {Manifest.permission.ACCESS_FINE_LOCATION} : new String[0];
    }

    boolean allowed(String role) {
        for (String p : permissions(role)) {
            if (context.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    private BluetoothAdapter adapter() {
        return manager == null ? null : manager.getAdapter();
    }

    /** ready, denied, off, location, noadvert or unsupported. */
    @SuppressLint("MissingPermission")
    String state(String role) {
        BluetoothAdapter a = adapter();
        if (a == null || !context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) return "unsupported";
        if (!allowed(role)) return "denied";
        if (!a.isEnabled()) return "off";
        if (HOST.equals(role) && a.getBluetoothLeAdvertiser() == null) return "noadvert";
        if (JOIN.equals(role) && Build.VERSION.SDK_INT < 31 && !locationOn()) return "location";
        return "ready";
    }

    private boolean locationOn() {
        LocationManager m = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        if (m == null) return true;
        try {
            if (Build.VERSION.SDK_INT >= 28) return m.isLocationEnabled();
            return m.isProviderEnabled(LocationManager.GPS_PROVIDER) || m.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        } catch (RuntimeException e) {
            return true;
        }
    }

    void report(String role, String state) {
        this.role = role;
        send(event("radio", "role", role, "s", state));
    }

    /** Bluetooth was switched on or off while a multiplayer screen is open. */
    void switched(boolean on) {
        if (!on) {
            boolean open = host.isOpen();
            host.bluetoothOff();
            guest.bluetoothOff();
            if (open) hosting(false, "off"); // the game keeps asking until the room can be announced again
        }
        if (role != null) report(role, on ? state(role) : "off");
    }

    /** Returns false for a command that isn't about Bluetooth. */
    boolean command(JSONObject c) throws JSONException {
        String name = c.getString("c");
        try {
            switch (name) {
                case "host":
                    announce(c.getString("uuid"), c.optString("tail", ""));
                    return true;
                case "unhost":
                    host.close();
                    return true;
                case "scan":
                    guest.search(c.getBoolean("on"));
                    return true;
                case "connect":
                    guest.connect(c.getString("id"), c.getInt("k"));
                    return true;
                case "drop":
                    if (guest.isTarget(c.getString("id"))) guest.hangUp();
                    host.drop(c.getString("id"));
                    return true;
                case "send": {
                    String id = c.getString("id");
                    byte[] bytes = Base64.decode(c.getString("d"), Base64.DEFAULT);
                    if (host.hasGuest(id)) host.send(id, bytes);
                    else if (guest.isTarget(id)) guest.send(bytes);
                    else sent(id, false);
                    return true;
                }
                default:
                    return false;
            }
        } catch (SecurityException e) {
            // The permission was taken away in settings while the app was open.
            if (role != null) report(role, "denied");
            return true;
        } catch (IllegalStateException e) {
            // Bluetooth went off between checking and calling.
            if (role != null) report(role, state(role));
            return true;
        }
    }

    private void announce(String uuid, String tail) {
        String s = state(HOST);
        if (s.equals("ready")) host.announce(manager, uuid, tail);
        else hosting(false, s);
    }

    void shutdown() {
        role = null;
        guest.search(false);
        guest.hangUp();
        host.close();
    }

    // ------------------------------------------------------------ events for the game

    private static JSONObject event(String name, Object... pairs) {
        JSONObject o = new JSONObject();
        try {
            o.put("e", name);
            for (int i = 0; i < pairs.length; i += 2) o.put((String) pairs[i], pairs[i + 1] == null ? JSONObject.NULL : pairs[i + 1]);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        return o;
    }

    private void send(JSONObject e) {
        out.event(e);
    }

    @Override
    public void hosting(boolean ok, String why) {
        send(event("hosting", "ok", ok, "why", why));
        if (!ok && "noadvert".equals(why)) report(HOST, "noadvert");
    }

    @Override
    public void guestUp(String id, int room) {
        send(event("up", "id", id, "size", room));
    }

    @Override
    public void guestRoom(String id, int room) {
        send(event("size", "id", id, "size", room));
    }

    @Override
    public void guestDown(String id) {
        send(event("down", "id", id, "why", "lost"));
    }

    @Override
    public void data(String id, byte[] bytes) {
        send(event("data", "id", id, "d", Base64.encodeToString(bytes, Base64.NO_WRAP)));
    }

    @Override
    public void sent(String id, boolean ok) {
        send(event("sent", "id", id, "ok", ok));
    }

    @Override
    public void found(String id, List<String> uuids, String name, String text, int signal) {
        send(event("found", "id", id, "u", new JSONArray(uuids), "n", name, "m", text, "r", signal));
    }

    @Override
    public void searchFailed(int code) {
        send(event("scanfail", "why", code));
    }

    @Override
    public void hostUp(String id, int attempt, int room) {
        send(event("up", "id", id, "k", attempt, "size", room));
    }

    @Override
    public void hostRoom(String id, int room) {
        send(event("size", "id", id, "size", room));
    }

    @Override
    public void hostDown(String id, int attempt, String why) {
        send(event("down", "id", id, "k", attempt, "why", why));
    }
}
