using System.Text.Json;
using Realms;

Guid localId = Guid.Empty;
int beatmapId = 0, setId = 0;
bool list = args is [_, "list"];
bool local = args.Length == 3 && args[1] == "local" && Guid.TryParseExact(args[2], "D", out localId);
bool submitted = args.Length == 3 && int.TryParse(args[1], out beatmapId) && beatmapId > 0
    && int.TryParse(args[2], out setId) && setId > 0;
if ((!list && !local && !submitted) || !File.Exists(args[0]))
{
    Console.Error.WriteLine("Expected a Realm snapshot and either a catalog request or mapset identifiers.");
    return 1;
}

try
{
    // The caller owns a disposable database snapshot. Dynamic queries avoid a schema migration.
    using var realm = Realm.GetInstance(new RealmConfiguration(args[0])
    {
        IsDynamic = true,
        IsReadOnly = true,
    });
    var sets = realm.DynamicApi.All("BeatmapSet");
    var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
    if (list)
    {
        var rows = sets.Filter("DeletePending == false").AsEnumerable().Select(DescribeMapset).OfType<CatalogRow>();
        Console.WriteLine(JsonSerializer.Serialize(rows, json));
        return 0;
    }

    if (local)
    {
        var set = sets.Filter("ID == $0 AND DeletePending == false", localId).FirstOrDefault();
        if (set is null || set.DynamicApi.GetList<IRealmObjectBase>("Beatmaps").Count == 0)
        {
            Console.Error.WriteLine("This osu!lazer mapset is no longer available. Reopen Mapsets to refresh.");
            return 2;
        }
        Console.WriteLine(JsonSerializer.Serialize(ReadMapset(set, null), json));
        return 0;
    }

    var matches = sets.Filter("OnlineID == $0 AND DeletePending == false", setId).AsEnumerable()
        .SelectMany(set => set.DynamicApi.GetList<IRealmObjectBase>("Beatmaps")
        .Where(beatmap => beatmap.DynamicApi.Get<long>("OnlineID") == beatmapId)
        .Select(beatmap => (Set: set, Beatmap: beatmap))).Take(2).ToArray();
    if (matches.Length != 1)
    {
        Console.Error.WriteLine(matches.Length == 0
            ? "This submitted difficulty was not found in the selected osu!lazer library."
            : "Several local copies match this difficulty. Choose the copy you want in Mapsets.");
        return 2;
    }

    var (match, reference) = matches[0];
    Console.WriteLine(JsonSerializer.Serialize(ReadMapset(match, reference), json));
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine($"Could not read the osu!lazer catalog. {error.Message}");
    return 3;
}

static object ReadMapset(IRealmObjectBase set, IRealmObjectBase? reference)
{
    return new
    {
        id = set.DynamicApi.Get<Guid>("ID"),
        referenceHash = reference?.DynamicApi.Get<string>("Hash"),
        difficultyHashes = set.DynamicApi.GetList<IRealmObjectBase>("Beatmaps")
            .Select(beatmap => beatmap.DynamicApi.Get<string>("Hash")).ToArray(),
        files = set.DynamicApi.GetList<IRealmObjectBase>("Files").Select(usage => new
        {
            name = usage.DynamicApi.Get<string>("Filename"),
            hash = usage.DynamicApi.Get<IRealmObjectBase>("File").DynamicApi.Get<string>("Hash"),
        }).ToArray(),
    };
}

static CatalogRow? DescribeMapset(IRealmObjectBase set)
{
    var beatmaps = set.DynamicApi.GetList<IRealmObjectBase>("Beatmaps");
    if (beatmaps.Count == 0) return null;
    var metadata = beatmaps[0].DynamicApi.Get<IRealmObjectBase>("Metadata").DynamicApi;
    var title = metadata.Get<string>("Title");
    var titleUnicode = metadata.Get<string>("TitleUnicode");
    var artist = metadata.Get<string>("Artist");
    var artistUnicode = metadata.Get<string>("ArtistUnicode");
    var mapper = metadata.Get<IRealmObjectBase>("Author")?.DynamicApi.Get<string>("Username");
    var background = metadata.Get<string>("BackgroundFile").Replace('\\', '/');
    string? coverHash = null;
    if (Path.GetExtension(background).ToLowerInvariant() is ".png" or ".jpg" or ".jpeg" or ".webp")
    {
        var cover = set.DynamicApi.GetList<IRealmObjectBase>("Files").FirstOrDefault(file =>
            file.DynamicApi.Get<string>("Filename").Replace('\\', '/').Equals(background, StringComparison.OrdinalIgnoreCase));
        coverHash = cover?.DynamicApi.Get<IRealmObjectBase>("File").DynamicApi.Get<string>("Hash");
    }

    return new CatalogRow(
        set.DynamicApi.Get<Guid>("ID"),
        string.IsNullOrWhiteSpace(titleUnicode) ? (string.IsNullOrWhiteSpace(title) ? "Untitled mapset" : title) : titleUnicode,
        string.IsNullOrWhiteSpace(artistUnicode) ? artist : artistUnicode,
        mapper,
        set.DynamicApi.Get<DateTimeOffset>("DateAdded").ToUnixTimeMilliseconds(),
        beatmaps.Select(beatmap => beatmap.DynamicApi.Get<IRealmObjectBase>("Ruleset").DynamicApi.Get<long>("OnlineID"))
            .Where(mode => mode is >= 0 and <= 3).Distinct().ToArray(),
        string.Join(" ", title, titleUnicode, artist, artistUnicode, mapper),
        coverHash
    );
}

sealed record CatalogRow(Guid Id, string Title, string Artist, string? Mapper, long Saved, long[] Modes, string Search, string? CoverHash);
