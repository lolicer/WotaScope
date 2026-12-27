use std::{
    env,
    io::{self, Read},
    time::Instant,
};
use stratum_dsp::{analyze_bpm, AnalysisConfig};
use windows_sys::Win32::System::{
    ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS},
    Threading::GetCurrentProcess,
};

fn peak() -> usize {
    let mut stats = PROCESS_MEMORY_COUNTERS::default();
    // SAFETY: 当前进程的伪句柄始终有效，输出结构与传入的字节数一致。
    let ok = unsafe {
        GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut stats,
            size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
        )
    };
    assert_ne!(ok, 0);
    stats.PeakWorkingSetSize
}

fn main() {
    let rate: u32 = env::args().nth(1).unwrap().parse().unwrap();
    let mut bytes = Vec::new();
    io::stdin().read_to_end(&mut bytes).unwrap();
    let samples: Vec<f32> = bytes
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
        .collect();
    let config = AnalysisConfig::default();
    let base = peak();
    let mut times = Vec::new();
    for i in 0..3 {
        let start = Instant::now();
        let result = analyze_bpm(&samples, rate, &config);
        times.push(start.elapsed().as_secs_f64() * 1000.);
        if i == 0 {
            match result {
                Ok(result) => print!(
                    "{{\"raw\":{},\"confidence\":{},\"grid\":{},",
                    result.bpm, result.bpm_confidence, result.grid_stability
                ),
                Err(_) if samples.iter().all(|x| *x == 0.) => print!("{{\"raw\":null,"),
                Err(err) => panic!("{err}"),
            }
        }
    }
    println!("\"ms\":{times:?},\"extra\":{}}}", peak() - base);
}
