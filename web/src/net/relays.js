// The servers phones meet through when they play online.
//
// These are free public message relays (MQTT over secure WebSockets) that anyone may use for trying
// things out. The app connects to all of them at once, so the game keeps going if one is down, but
// nobody promises they will always be there. For an app with many players, run your own relay
// (see "Playing online" in the README) and list it here instead.
export const RELAYS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

// These only tell a phone its own internet address, so two phones can try to connect directly.
export const ADDRESS_HELPERS = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];
