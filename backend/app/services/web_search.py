import httpx

async def search_web(query: str, max_results: int = 5) -> list[dict[str, str]]:
    if not query.strip():
        return []

    url = "https://api.duckduckgo.com/"
    params = {
        "q": query,
        "format": "json",
        "no_html": "1",
        "skip_disambig": "1",
    }

    async with httpx.AsyncClient(timeout=10.0) as client:
        res = await client.get(url, params=params)
        res.raise_for_status()
        data = res.json()

    results: list[dict[str, str]] = []
    if data.get("AbstractText"):
        results.append({
            "title": data.get("Heading") or query,
            "snippet": data["AbstractText"],
            "url": data.get("AbstractURL") or "",
        })

    for item in data.get("RelatedTopics", []):
        if len(results) >= max_results:
            break
        if isinstance(item, dict) and item.get("Text"):
            results.append({
                "title": item.get("Text")[:80],
                "snippet": item.get("Text"),
                "url": item.get("FirstURL") or "",
            })

    return results[:max_results]

def format_search_context(results: list[dict[str, str]]) -> str:
    if not results:
        return ""
    lines = ["Live Web Research Results (cite relevant URLs):"]
    for i, r in enumerate(results, start=1):
        lines.append(f"{i}. {r['title']}\n   Snippet: {r['snippet']}\n   URL: {r['url']}")
    return "\n".join(lines)
