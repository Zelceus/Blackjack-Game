package app.blazinblackjack;

import java.util.UUID;

/** The identifiers both apps use. The iOS app has the same ones in BJIds.m. */
final class BleIds {
    static final UUID SERVICE = UUID.fromString("b6e8c26c-941e-4a64-8f99-eed930f3a7ab");
    /** Guests write here. */
    static final UUID TO_HOST = UUID.fromString("945cbaca-7d9d-419b-a637-531d3a222d90");
    /** The host notifies here. */
    static final UUID TO_GUEST = UUID.fromString("62eede92-264e-4188-adf0-c6d611031b70");
    /** The standard "turn notifications on" switch every notifying characteristic has. */
    static final UUID SWITCH = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    /** Rooms announce themselves with an identifier that starts like this; see web/src/net/advert.js. */
    static final String ROOM_MARK = "b14c4a21-";
    /** 0xFFFF is reserved for software without a registered company number. */
    static final int COMPANY = 0xFFFF;
    /** Largest value one Bluetooth attribute can hold. */
    static final int MAX_VALUE = 512;

    private BleIds() {}

    /** Room for our own bytes in one packet, given the negotiated packet size. */
    static int room(int mtu) {
        return Math.min(Math.max(mtu, 23) - 3, MAX_VALUE);
    }
}
