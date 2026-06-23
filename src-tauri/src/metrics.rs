use serde::Serialize;
use std::sync::Mutex;
use sysinfo::{Disks, System};

pub struct MetricsState {
    system: Mutex<System>,
}

impl MetricsState {
    pub fn new() -> Self {
        let mut system = System::new_all();
        system.refresh_all();
        Self {
            system: Mutex::new(system),
        }
    }
}

#[derive(Serialize, Clone)]
pub struct ProcessUsage {
    pub pid: u32,
    pub name: String,
    pub cpu_percent: f32,
    pub memory_bytes: u64,
}

#[derive(Serialize, Clone)]
pub struct SystemSnapshot {
    pub cpu_percent: f32,
    pub memory_percent: f32,
    pub disk_used_percent: f32,
    pub network_bytes_per_second: f64,
    pub top_processes: Vec<ProcessUsage>,
}

#[tauri::command]
pub fn get_snapshot(state: tauri::State<MetricsState>) -> SystemSnapshot {
    let mut system = state.system.lock().unwrap();
    system.refresh_cpu_usage();
    system.refresh_memory();
    system.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

    let cpu_percent = system.global_cpu_usage();

    let total_memory = system.total_memory().max(1);
    let used_memory = system.used_memory();
    let memory_percent = (used_memory as f64 / total_memory as f64 * 100.0) as f32;

    let disks = Disks::new_with_refreshed_list();
    let (total_space, available_space) = disks
        .iter()
        .fold((0u64, 0u64), |(total, available), disk| {
            (total + disk.total_space(), available + disk.available_space())
        });
    let disk_used_percent = if total_space > 0 {
        ((total_space - available_space) as f64 / total_space as f64 * 100.0) as f32
    } else {
        0.0
    };

    let network_bytes_per_second = sample_network_bytes_per_second();

    let mut processes: Vec<ProcessUsage> = system
        .processes()
        .values()
        .map(|p| ProcessUsage {
            pid: p.pid().as_u32(),
            name: p.name().to_string_lossy().to_string(),
            cpu_percent: p.cpu_usage(),
            memory_bytes: p.memory(),
        })
        .collect();

    processes.sort_by(|a, b| b.cpu_percent.partial_cmp(&a.cpu_percent).unwrap());
    processes.truncate(8);

    SystemSnapshot {
        cpu_percent,
        memory_percent,
        disk_used_percent,
        network_bytes_per_second,
        top_processes: processes,
    }
}

fn sample_network_bytes_per_second() -> f64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Instant;

    static LAST_BYTES: AtomicU64 = AtomicU64::new(0);
    static LAST_TIME: Mutex<Option<Instant>> = Mutex::new(None);

    let networks = sysinfo::Networks::new_with_refreshed_list();
    let total_bytes: u64 = networks
        .iter()
        .map(|(_, data)| data.total_received() + data.total_transmitted())
        .sum();

    let now = Instant::now();
    let mut last_time = LAST_TIME.lock().unwrap();
    let previous_bytes = LAST_BYTES.load(Ordering::Relaxed);

    let bytes_per_second = match *last_time {
        Some(prev) if previous_bytes > 0 => {
            let elapsed = now.duration_since(prev).as_secs_f64().max(0.001);
            (total_bytes.saturating_sub(previous_bytes)) as f64 / elapsed
        }
        _ => 0.0,
    };

    LAST_BYTES.store(total_bytes, Ordering::Relaxed);
    *last_time = Some(now);

    bytes_per_second
}
