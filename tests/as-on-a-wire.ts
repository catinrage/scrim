/**
 * Every loopback "as on a wire" (not a test file: a preload). With it, a test that plays through a loopback link
 * (net/loopback.ts) has each of its messages packed to the wire's bytes and unpacked again (net/wire/) — what a
 * socket's link does to them — unless the test asked for a way of its own:
 *
 *   bun test --preload ./tests/as-on-a-wire.ts tests/server-match.test.ts tests/replica-driver.test.ts …
 *
 * tests/net-wire-suite.test.ts runs the loopback's own suite this way.
 */
import { loopbackCopy } from "../src/net/loopback";

loopbackCopy("wire");
