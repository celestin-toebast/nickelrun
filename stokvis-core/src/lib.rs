//! StokvisRunning rekenkern: VDOT (Daniels/Gilbert), tempo's, voorspellingen,
//! TRIMP-belasting en de CRC-16 van het FIT-formaat. Geen std, geen allocaties.
#![no_std]
use libm::{exp, sqrt};

const A: f64 = 0.000104;
const B: f64 = 0.182258;

#[no_mangle]
pub extern "C" fn vdot_from(dist_m: f64, time_s: f64) -> f64 {
    let t = time_s / 60.0;
    let v = dist_m / t;
    let vo2 = -4.60 + B * v + A * v * v;
    let pct = 0.8 + 0.1894393 * exp(-0.012778 * t) + 0.2989558 * exp(-0.1932605 * t);
    vo2 / pct
}

/// Tempo in sec/km bij een deel van VO2max.
#[no_mangle]
pub extern "C" fn pace_at_fraction(vdot: f64, frac: f64) -> f64 {
    let c = -4.60 - vdot * frac;
    let v = (-B + sqrt(B * B - 4.0 * A * c)) / (2.0 * A);
    60000.0 / v
}

/// Voorspelde eindtijd in seconden (bisectie, zoals in de JS-versie).
#[no_mangle]
pub extern "C" fn predict_time(vdot: f64, dist_m: f64) -> f64 {
    let (mut lo, mut hi) = (dist_m / 8.0, dist_m / 1.2);
    for _ in 0..70 {
        let mid = (lo + hi) / 2.0;
        if vdot_from(dist_m, mid) > vdot { lo = mid } else { hi = mid }
    }
    (lo + hi) / 2.0
}

/// Banister TRIMP voor één training. avg_hr <= 0 betekent: onbekend.
#[no_mangle]
pub extern "C" fn load_of(dur_s: f64, avg_hr: f64, rest_hr: f64, max_hr: f64) -> f64 {
    let min = dur_s / 60.0;
    let x = if avg_hr > 0.0 {
        let d = max_hr - rest_hr;
        let r = (avg_hr - rest_hr) / if d > 40.0 { d } else { 40.0 };
        if r < 0.2 { 0.2 } else if r > 1.0 { 1.0 } else { r }
    } else {
        0.62
    };
    min * x * 0.64 * exp(1.92 * x)
}

const CRC_T: [u16; 16] = [
    0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401,
    0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400,
];
fn crc_byte(crc: u16, byte: u8) -> u16 {
    let mut c = crc;
    let mut tmp = CRC_T[(c & 0xF) as usize];
    c = (c >> 4) & 0x0FFF;
    c = c ^ tmp ^ CRC_T[(byte & 0xF) as usize];
    tmp = CRC_T[(c & 0xF) as usize];
    c = (c >> 4) & 0x0FFF;
    c ^ tmp ^ CRC_T[((byte >> 4) & 0xF) as usize]
}

// Gedeelde buffer met JS: invoer voor crc16, uitvoer voor paces.
static mut BUF: [u8; 65536] = [0; 65536];

#[no_mangle]
pub extern "C" fn buf_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(BUF) as *mut u8
}
#[no_mangle]
pub extern "C" fn buf_len() -> u32 { 65536 }

/// CRC-16 van de eerste `len` bytes in de buffer.
#[no_mangle]
pub extern "C" fn crc16(len: u32) -> u32 {
    let n = if len > 65536 { 65536 } else { len as usize };
    let p = buf_ptr();
    let mut c: u16 = 0;
    for i in 0..n {
        c = crc_byte(c, unsafe { *p.add(i) });
    }
    c as u32
}

/// Schrijft 8 f64's naar de buffer (sec/km): easySlow, easyFast, T, I, M, HM, 10k, 5k.
#[no_mangle]
pub extern "C" fn paces(vdot: f64) {
    let out = buf_ptr() as *mut f64;
    let v = [
        pace_at_fraction(vdot, 0.62), pace_at_fraction(vdot, 0.72),
        pace_at_fraction(vdot, 0.88), pace_at_fraction(vdot, 0.975),
        predict_time(vdot, 42195.0) / 42.195, predict_time(vdot, 21097.0) / 21.097,
        predict_time(vdot, 10000.0) / 10.0, predict_time(vdot, 5000.0) / 5.0,
    ];
    for (i, x) in v.iter().enumerate() {
        unsafe { out.add(i).write(*x) };
    }
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
