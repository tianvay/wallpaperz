using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MochaWallpaper;

// Tower Bridge's lift times for wallpapers that show the bridge (Mocha Big Ben). towerbridge.org.uk publishes them only
// as an HTML page without CORS, so a page served from wallpaper.local cannot read them; the app downloads the page,
// reads the lifts out of it and hands them over on request ("mocha:bridgelifts" web message). Nothing is downloaded
// until a wallpaper asks; after that once an hour. The last list is cached in %LocalAppData%, for a restart offline.
class BridgeLifts
{
    const string Url = "https://www.towerbridge.org.uk/bridge-lifts";
    static readonly HttpClient http = CreateClient();
    static string CachePath => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MochaWallpaper", "bridgelifts.json");
    readonly System.Windows.Forms.Timer timer = new() { Interval = 60 * 60 * 1000 };
    string json;
    bool started, loading;

    public event Action Changed;

    static HttpClient CreateClient()
    {
        var h = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        h.DefaultRequestHeaders.UserAgent.ParseAdd("MochaWallpaper/1.0 (desktop wallpaper; bridge lift times)");
        return h;
    }

    public BridgeLifts()
    {
        try { if (File.Exists(CachePath)) json = File.ReadAllText(CachePath); } catch { }
        timer.Tick += (_, _) => Refresh();
    }

    // What the page receives: {"type":"bridgelifts","updated":"…","lifts":[{"d":"2026-12-31","t":"19:15","dir":"up","kind":"Paddle Steamer","vessel":"Dixie Queen"}, …]}
    // (dates and times are London local time, as the page gives them)
    public string Message
    {
        get
        {
            if (!started) { started = true; timer.Start(); Refresh(); }
            return json;
        }
    }

    static readonly Regex Item = new(
        @"time-table__heading"">\s*\w+\s+(?<date>\d{1,2}\s+\w+\s+\d{4})\s*<" +
        @"|<p>\s*<strong>\s*(?<time>\d{1,2}:\d{2})\s*</strong>\s*(?<dir>Upriver|Downriver)\s*</p>\s*<p>(?<kind>[^<]*)</p>\s*<p>\s*<strong>(?<vessel>[^<]*)</strong>",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // the lifts on one page, in order; more pages follow while the pagination links to them
    static List<object> Parse(string html, List<object> into)
    {
        string day = null;
        foreach (Match m in Item.Matches(html))
        {
            if (m.Groups["date"].Success)
            {
                day = DateTime.TryParseExact(Regex.Replace(m.Groups["date"].Value, @"\s+", " "), "d MMMM yyyy", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)
                    ? d.ToString("yyyy-MM-dd") : null;
                continue;
            }
            if (day == null) continue;
            into.Add(new
            {
                d = day,
                t = m.Groups["time"].Value.PadLeft(5, '0'),
                dir = m.Groups["dir"].Value.StartsWith("Up", StringComparison.OrdinalIgnoreCase) ? "up" : "down",
                kind = WebUtility.HtmlDecode(m.Groups["kind"].Value).Trim(),
                vessel = WebUtility.HtmlDecode(m.Groups["vessel"].Value).Trim()
            });
        }
        return into;
    }

    async void Refresh()
    {
        if (loading) return;
        loading = true;
        try
        {
            var lifts = new List<object>();
            for (int page = 1; page <= 5; page++)
            {
                var html = await http.GetStringAsync(page == 1 ? Url : $"{Url}?page={page}");
                int before = lifts.Count;
                Parse(html, lifts);
                if (lifts.Count == before || !html.Contains($"page={page + 1}")) break;
            }
            json = JsonSerializer.Serialize(new { type = "bridgelifts", updated = DateTime.UtcNow.ToString("o"), lifts });
            try { Directory.CreateDirectory(Path.GetDirectoryName(CachePath)!); File.WriteAllText(CachePath, json); } catch { }
            Changed?.Invoke();
        }
        catch { }   // offline or the page changed: keep the last list
        finally { loading = false; }
    }
}
