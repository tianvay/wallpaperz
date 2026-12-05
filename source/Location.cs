using System.Globalization;

namespace MochaWallpaper;

// The home location some wallpapers draw (sun times, the world map). It is stored in config.json and handed to
// web wallpapers as "?loc=lat,lon"; pages without a location fall back to the main city of the Windows time zone.
static class HomeLocation
{
    // "48.16,10.80" with invariant dots, or null when the text is not a valid latitude/longitude pair.
    public static string Parse(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var t = text.Trim().Replace('°', ' ');
        string[] parts;
        // "48.16, 10.80" / "48.16 10.80" / German "48,16; 10,80" or "48,16 10,80"
        if (t.Contains(';')) parts = t.Split(';');
        else if (t.Contains('.')) parts = t.Split(new[] { ',', ' ' }, StringSplitOptions.RemoveEmptyEntries);
        else parts = t.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 2) return null;
        if (!TryNum(parts[0], out var lat) || !TryNum(parts[1], out var lon)) return null;
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
        return Format(lat, lon);
    }

    static bool TryNum(string s, out double v) =>
        double.TryParse(s.Trim().Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out v);

    public static string Format(double lat, double lon) =>
        lat.ToString("0.00##", CultureInfo.InvariantCulture) + "," + lon.ToString("0.00##", CultureInfo.InvariantCulture);

    public static string Query(Config cfg) => Parse(cfg.Location) is string loc ? "?loc=" + loc : "";

    static readonly (string Name, double Lat, double Lon)[] Cities =
    {
        ("Amsterdam", 52.37, 4.90), ("Athens", 37.98, 23.73), ("Bangkok", 13.76, 100.50), ("Barcelona", 41.39, 2.17),
        ("Berlin", 52.52, 13.40), ("Bogotá", 4.71, -74.07), ("Brussels", 50.85, 4.35), ("Buenos Aires", -34.60, -58.38),
        ("Cairo", 30.04, 31.24), ("Cape Town", -33.92, 18.42), ("Chicago", 41.88, -87.63), ("Cologne", 50.94, 6.96),
        ("Copenhagen", 55.68, 12.57), ("Delhi", 28.61, 77.21), ("Dubai", 25.20, 55.27), ("Dublin", 53.35, -6.26),
        ("Frankfurt", 50.11, 8.68), ("Hamburg", 53.55, 9.99), ("Helsinki", 60.17, 24.94), ("Hong Kong", 22.32, 114.17),
        ("Istanbul", 41.01, 28.98), ("Jakarta", -6.21, 106.85), ("Lisbon", 38.72, -9.14), ("London", 51.51, -0.13),
        ("Los Angeles", 34.05, -118.24), ("Madrid", 40.42, -3.70), ("Mexico City", 19.43, -99.13), ("Milan", 45.46, 9.19),
        ("Moscow", 55.76, 37.62), ("Mumbai", 19.08, 72.88), ("Munich", 48.14, 11.58), ("Nairobi", -1.29, 36.82),
        ("New York", 40.71, -74.01), ("Oslo", 59.91, 10.75), ("Paris", 48.86, 2.35), ("Prague", 50.08, 14.44),
        ("Reykjavík", 64.15, -21.94), ("Rome", 41.90, 12.50), ("San Francisco", 37.77, -122.42), ("São Paulo", -23.55, -46.63),
        ("Seoul", 37.57, 126.98), ("Shanghai", 31.23, 121.47), ("Singapore", 1.35, 103.82), ("Stockholm", 59.33, 18.07),
        ("Sydney", -33.87, 151.21), ("Tokyo", 35.68, 139.69), ("Toronto", 43.65, -79.38), ("Vancouver", 49.28, -123.12),
        ("Vienna", 48.21, 16.37), ("Warsaw", 52.23, 21.01), ("Zurich", 47.38, 8.54),
    };

    // Returns true when the user saved a change (cfg.Location is then updated; "" means: use the time zone).
    public static bool Edit(Config cfg)
    {
        using var f = new Form
        {
            Text = "Mocha Wallpaper – Location", FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterScreen,
            MaximizeBox = false, MinimizeBox = false, ShowInTaskbar = true, TopMost = true, AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(14), Font = new Font("Segoe UI", 10f)
        };
        var grid = new TableLayoutPanel { ColumnCount = 2, AutoSize = true, Dock = DockStyle.Fill };
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 300));
        var info = new Label
        {
            AutoSize = true, MaximumSize = new Size(440, 0), Margin = new Padding(0, 0, 0, 12),
            Text = "Wallpapers that show the sun, the moon or a world map use this place. " +
                   "Enter its latitude and longitude (for example 48.16, 10.80; south and west are negative) or pick a city. " +
                   "Leave it empty to use the main city of your Windows time zone."
        };
        grid.Controls.Add(info, 0, 0); grid.SetColumnSpan(info, 2);
        var city = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Dock = DockStyle.Fill };
        city.Items.Add("—");
        foreach (var c in Cities) city.Items.Add(c.Name);
        city.SelectedIndex = 0;
        var coords = new TextBox { Dock = DockStyle.Fill, Text = Parse(cfg.Location)?.Replace(",", ", ") ?? "" };
        var status = new Label { AutoSize = true, ForeColor = Color.Firebrick, Margin = new Padding(0, 6, 0, 0) };
        grid.Controls.Add(new Label { Text = "City", AutoSize = true, Anchor = AnchorStyles.Left, Margin = new Padding(0, 6, 12, 6) }, 0, 1);
        grid.Controls.Add(city, 1, 1);
        grid.Controls.Add(new Label { Text = "Latitude, longitude", AutoSize = true, Anchor = AnchorStyles.Left, Margin = new Padding(0, 6, 12, 6) }, 0, 2);
        grid.Controls.Add(coords, 1, 2);
        grid.Controls.Add(status, 0, 3); grid.SetColumnSpan(status, 2);
        city.SelectedIndexChanged += (_, _) =>
        {
            if (city.SelectedIndex <= 0) return;
            var c = Cities[city.SelectedIndex - 1];
            coords.Text = Format(c.Lat, c.Lon).Replace(",", ", ");
        };
        var buttons = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 12, 0, 0) };
        var ok = new Button { Text = "Save", AutoSize = true };
        var cancel = new Button { Text = "Cancel", AutoSize = true, DialogResult = DialogResult.Cancel };
        var clear = new Button { Text = "Use time zone", AutoSize = true };
        buttons.Controls.AddRange(new Control[] { cancel, ok, clear });
        grid.Controls.Add(buttons, 0, 4); grid.SetColumnSpan(buttons, 2);
        f.Controls.Add(grid);
        f.AcceptButton = ok; f.CancelButton = cancel;
        string result = null;
        ok.Click += (_, _) =>
        {
            if (string.IsNullOrWhiteSpace(coords.Text)) { result = ""; f.DialogResult = DialogResult.OK; return; }
            var loc = Parse(coords.Text);
            if (loc == null) { status.Text = "Please enter two numbers: latitude (−90…90), longitude (−180…180)."; return; }
            result = loc; f.DialogResult = DialogResult.OK;
        };
        clear.Click += (_, _) => { result = ""; f.DialogResult = DialogResult.OK; };
        if (f.ShowDialog() != DialogResult.OK || result == null || result == (Parse(cfg.Location) ?? "")) return false;
        cfg.Location = result;
        cfg.Save();
        return true;
    }
}
