using System.Net.Http;
using System.Text.Json;

namespace MochaWallpaper;

// Calendars for wallpapers that show appointments (Mocha Calendrier). The user enters the secret iCal addresses of
// their calendars (Google: Settings > calendar > "Secret address in iCal format"); the app downloads them every
// 15 minutes, because a page served from wallpaper.local may not fetch them itself (CORS), and hands the raw iCal
// text to the page on request ("mocha:calendar" web message). The addresses live only in config.json; the last
// download is cached in %LocalAppData% so the calendar has its appointments right after a restart, even offline.
class CalendarFeed
{
    readonly Config cfg;
    readonly System.Windows.Forms.Timer timer = new() { Interval = 15 * 60 * 1000 };
    static readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(30) };
    static string CachePath => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MochaWallpaper", "calendar.json");
    string json;
    bool loading;

    public event Action Changed;
    public string LastError { get; private set; }

    public CalendarFeed(Config cfg)
    {
        this.cfg = cfg;
        try { if (File.Exists(CachePath) && Urls().Count > 0) json = File.ReadAllText(CachePath); } catch { }
        timer.Tick += (_, _) => Refresh();
        timer.Start();
        Refresh();
    }

    public List<string> Urls() => (cfg.CalendarUrls ?? "")
        .Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
        .Select(u => u.StartsWith("webcal://", StringComparison.OrdinalIgnoreCase) ? "https://" + u[9..] : u)
        .Where(u => Uri.TryCreate(u, UriKind.Absolute, out var x) && x.Scheme == Uri.UriSchemeHttps)
        .ToList();

    // What the page receives: {"type":"calendar","updated":"…","calendars":["BEGIN:VCALENDAR…", …]}
    public string Message => json ?? JsonSerializer.Serialize(new { type = "calendar", updated = (string)null, calendars = Array.Empty<string>() });

    public async void Refresh()
    {
        if (loading) return;
        var urls = Urls();
        if (urls.Count == 0)
        {
            json = null; LastError = null;
            try { File.Delete(CachePath); } catch { }
            Changed?.Invoke();
            return;
        }
        loading = true;
        try
        {
            var texts = new List<string>();
            string error = null;
            foreach (var u in urls)
            {
                try
                {
                    var t = await http.GetStringAsync(u);
                    if (t.Contains("BEGIN:VCALENDAR")) texts.Add(t); else error = "One address did not return a calendar.";
                }
                catch (Exception ex) { error = "Could not load a calendar: " + ex.Message; }
            }
            LastError = error;
            // keep the old appointments when every download failed (offline)
            if (texts.Count == 0 && json != null) return;
            json = JsonSerializer.Serialize(new { type = "calendar", updated = DateTime.UtcNow.ToString("o"), calendars = texts });
            try { Directory.CreateDirectory(Path.GetDirectoryName(CachePath)!); File.WriteAllText(CachePath, json); } catch { }
            Changed?.Invoke();
        }
        finally { loading = false; }
    }

    // Returns true when the user saved a change.
    public bool Edit()
    {
        using var f = new Form
        {
            Text = "Mocha Wallpaper – Calendars", FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterScreen,
            MaximizeBox = false, MinimizeBox = false, TopMost = true, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
            Padding = new Padding(14), Font = new Font("Segoe UI", 10f)
        };
        var grid = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, Dock = DockStyle.Fill };
        grid.Controls.Add(new Label
        {
            AutoSize = true, MaximumSize = new Size(560, 0), Margin = new Padding(0, 0, 0, 10),
            Text = "Calendar wallpapers show the appointments of these calendars. Paste one iCal address per line.\n\n" +
                   "Google Calendar: Settings → your calendar → Integrate calendar → \"Secret address in iCal format\".\n\n" +
                   "Anyone who knows such an address can read the calendar, so treat it like a password. It is stored only " +
                   "in config.json on this PC and used for nothing but downloading the calendar every 15 minutes."
        });
        var box = new TextBox { Multiline = true, ScrollBars = ScrollBars.Vertical, WordWrap = false, Width = 560, Height = 120, Text = (cfg.CalendarUrls ?? "").Replace("\n", "\r\n").Replace("\r\r", "\r") };
        grid.Controls.Add(box);
        var status = new Label { AutoSize = true, ForeColor = Color.Firebrick, Margin = new Padding(0, 6, 0, 0), MaximumSize = new Size(560, 0), Text = LastError ?? "" };
        grid.Controls.Add(status);
        var buttons = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 10, 0, 0) };
        var ok = new Button { Text = "Save", AutoSize = true };
        var cancel = new Button { Text = "Cancel", AutoSize = true, DialogResult = DialogResult.Cancel };
        buttons.Controls.AddRange(new Control[] { cancel, ok });
        grid.Controls.Add(buttons);
        f.Controls.Add(grid);
        f.CancelButton = cancel;
        ok.Click += (_, _) =>
        {
            var bad = box.Lines.Select(l => l.Trim()).Where(l => l.Length > 0)
                .Where(l => !(l.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || l.StartsWith("webcal://", StringComparison.OrdinalIgnoreCase))).ToList();
            if (bad.Count > 0) { status.Text = "Every line must be an address starting with https:// or webcal://."; return; }
            f.DialogResult = DialogResult.OK;
        };
        if (f.ShowDialog() != DialogResult.OK) return false;
        var v = string.Join("\n", box.Lines.Select(l => l.Trim()).Where(l => l.Length > 0));
        if (v == (cfg.CalendarUrls ?? "")) return false;
        cfg.CalendarUrls = v;
        cfg.Save();
        Refresh();
        return true;
    }
}
