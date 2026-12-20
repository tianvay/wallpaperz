using System.Net.Http;
using System.Text.Json;

namespace MochaWallpaper;

// Pages from a short list of sites, on behalf of a wallpaper: most venues publish their hours, shows and exhibitions
// only as web pages without CORS, so a page served from wallpaper.local cannot read them. A wallpaper asks with the
// web message "mocha:fetch:<url>"; the app downloads the page (once per half hour per address, only from the hosts
// below), and posts {"type":"fetch","url":…,"ok":…,"text":…} to the wallpapers, which read what they need out of it.
// Only addresses a wallpaper asked for are downloaded, and only GET requests with no cookies.
class WebFetch
{
    static readonly HashSet<string> Hosts = new(StringComparer.OrdinalIgnoreCase)
    {
        "www.theviewfromtheshard.com", "www.tate.org.uk", "www.shakespearesglobe.com", "skygarden.london",
        "www.stpauls.co.uk", "www.towerbridge.org.uk", "now-api.parliament.uk", "www.hrp.org.uk", "www.semperoper.de",
    };
    const int MaxChars = 1_500_000;
    static readonly TimeSpan Fresh = TimeSpan.FromMinutes(30);
    static readonly HttpClient http = CreateClient();
    readonly Dictionary<string, (DateTime at, string json)> cache = new();
    readonly HashSet<string> loading = new();

    public event Action<string> Changed;   // the answer for one address, to post to the wallpapers

    static HttpClient CreateClient()
    {
        var h = new HttpClient(new HttpClientHandler { UseCookies = false }) { Timeout = TimeSpan.FromSeconds(30) };
        h.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64) MochaWallpaper/1.0");
        h.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en-GB,en;q=0.8");
        return h;
    }

    // the answer for "mocha:fetch:<url>": the cached page if it is fresh (null otherwise, it follows by Changed)
    public string Ask(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != Uri.UriSchemeHttps || !Hosts.Contains(u.Host))
            return JsonSerializer.Serialize(new { type = "fetch", url, ok = false, error = "host not allowed" });
        var key = u.AbsoluteUri;
        if (cache.TryGetValue(key, out var c))
        {
            if (DateTime.UtcNow - c.at < Fresh) return c.json;
            Load(key);
            return c.json;   // the old copy meanwhile
        }
        Load(key);
        return null;
    }

    async void Load(string url)
    {
        if (!loading.Add(url)) return;
        try
        {
            string json;
            try
            {
                using var r = await http.GetAsync(url);
                var text = await r.Content.ReadAsStringAsync();
                if (text.Length > MaxChars) text = text[..MaxChars];
                json = JsonSerializer.Serialize(new { type = "fetch", url, ok = r.IsSuccessStatusCode, status = (int)r.StatusCode, text });
            }
            catch (Exception e) { json = JsonSerializer.Serialize(new { type = "fetch", url, ok = false, error = e.GetType().Name }); }
            cache[url] = (DateTime.UtcNow, json);
            Changed?.Invoke(json);
        }
        finally { loading.Remove(url); }
    }
}
