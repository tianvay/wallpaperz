using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MochaWallpaper;

// Whether the Commons and the Lords sit right now, for the Ayrton Light in Mocha Big Ben. Parliament's annunciators (the
// screens around the Palace that show the business in each chamber) are published at now-api.parliament.uk, without
// CORS, so the app reads them and hands the state over on request ("mocha:parliament" web message). Nothing is
// downloaded until a wallpaper asks; then every two minutes.
class ParliamentNow
{
    const string Api = "https://now-api.parliament.uk/api/Message/message/";
    static readonly HttpClient http = CreateClient();
    readonly System.Windows.Forms.Timer timer = new() { Interval = 2 * 60 * 1000 };
    string json;
    bool started, loading;

    public event Action Changed;

    static HttpClient CreateClient()
    {
        var h = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
        h.DefaultRequestHeaders.UserAgent.ParseAdd("MochaWallpaper/1.0 (desktop wallpaper; Ayrton Light)");
        return h;
    }

    public ParliamentNow() => timer.Tick += (_, _) => Refresh();

    // {"type":"parliament","updated":"…","commons":{"sitting":true,"text":"QUESTION 7 · DIGITAL, CULTURE, MEDIA AND SPORT","since":"…"},"lords":{…}}
    public string Message
    {
        get
        {
            if (!started) { started = true; timer.Start(); Refresh(); }
            return json;
        }
    }

    // what the screens show when the House does not sit: a blank screen, "HOUSE ADJOURNED"/"HOUSE RISEN", or in the
    // morning the date and when the House meets
    static readonly Regex NotSitting = new(@"ADJOURNED|\bRISEN\b|\bROSE\b|NOT SITTING|WILL (MEET|SIT)|MEETS AT|^(MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    static async Task<object> Read(string screen)
    {
        using var doc = JsonDocument.Parse(await http.GetStringAsync(Api + screen + "/current"));
        var root = doc.RootElement;
        string text = "", since = null;
        foreach (var slide in root.GetProperty("slides").EnumerateArray())
        {
            var lines = new List<string>();
            foreach (var l in slide.GetProperty("lines").EnumerateArray())
            {
                var c = l.TryGetProperty("content", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : "";
                if (c == "" && l.TryGetProperty("member", out var m) && m.ValueKind == JsonValueKind.Object && m.TryGetProperty("nameDisplayAs", out var n)) c = n.GetString() ?? "";
                if (c != "") lines.Add(c);
            }
            if (lines.Count == 0) continue;
            text = string.Join(" · ", lines);
            if (slide.TryGetProperty("slideTime", out var st) && st.ValueKind == JsonValueKind.String) since = st.GetString();
            break;
        }
        bool disabled = root.TryGetProperty("annunciatorDisabled", out var d) && d.ValueKind == JsonValueKind.True;
        bool sitting = !disabled && text != "" && !NotSitting.IsMatch(text);
        return new { sitting, text = text.Length > 90 ? text[..90] + "…" : text, since };
    }

    async void Refresh()
    {
        if (loading) return;
        loading = true;
        try
        {
            var commons = await Read("CommonsMain");
            var lords = await Read("LordsMain");
            var next = JsonSerializer.Serialize(new { type = "parliament", updated = DateTime.UtcNow.ToString("o"), commons, lords });
            json = next;
            Changed?.Invoke();
        }
        catch { }   // offline: the page keeps its last answer and falls back on the calendar
        finally { loading = false; }
    }
}
