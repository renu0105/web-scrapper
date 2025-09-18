# 🌐 Intelligent Web Scraper API

A powerful, intelligent web scraping API built with Next.js that can extract clean article content from any website. Features advanced content filtering, caching, and both static (Cheerio) and dynamic (Puppeteer) scraping capabilities.

## ✨ Features

- **🚀 Dual Scraping Engines**: Cheerio for fast static content + Puppeteer for dynamic JavaScript-heavy sites
- **🧠 Intelligent Content Filtering**: Advanced algorithms to remove ads, scripts, and unwanted content
- **⚡ Smart Caching System**: In-memory caching with automatic expiration and cleanup
- **🎯 Comprehensive Article Extraction**: Title, content, author, publish date, description, and metadata
- **📊 Content Analytics**: Word count, reading time estimation, and content quality validation
- **🛡️ Error Handling**: Robust fallback mechanisms and detailed error reporting
- **⚙️ Configurable**: Flexible selectors and filtering patterns for different websites

## 🚀 Quick Start

### Prerequisites

- Node.js 18+
- npm/pnpm/yarn

### Installation

```bash
# Clone the repository
git clone <your-repo-url>
cd web-scrapper

# Install dependencies
npm install
# or
pnpm install

# Install Puppeteer Chrome (if not already installed)
npx puppeteer browsers install chrome

# Run development server
npm run dev
```

The API will be available at `http://localhost:3000/api/scrapper`

## 📖 API Documentation

### POST `/api/scrapper`

Scrape an article from a given URL.

**Request Body:**

```json
{
  "url": "https://example.com/article",
  "usePuppeteer": false,
  "bypassCache": false
}
```

**Parameters:**

- `url` (required): The URL of the article to scrape
- `usePuppeteer` (optional): Force use of Puppeteer for dynamic content
- `bypassCache` (optional): Bypass cache and force fresh scraping

**Response:**

```json
{
  "success": true,
  "data": {
    "title": "Article Title",
    "description": "Article description...",
    "content": "Full article content...",
    "author": "Author Name",
    "publishedDate": "2023-12-01T00:00:00Z",
    "imageUrl": "https://example.com/image.jpg",
    "source": "example.com",
    "url": "https://example.com/article",
    "wordCount": 850,
    "readingTime": 5
  },
  "cacheStats": {
    "size": 5,
    "maxSize": 100,
    "ttlMinutes": 30
  }
}
```

### GET `/api/scrapper`

Get API information and cache statistics.

## 🛠️ Usage Examples

### JavaScript/Node.js

```javascript
// Basic scraping
const response = await fetch("http://localhost:3000/api/scrapper", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    url: "https://news.example.com/article",
  }),
});

const data = await response.json();
console.log(data.data.title);
```

### cURL

```bash
# Basic request
curl -X POST http://localhost:3000/api/scrapper \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com/article"}'

# Force Puppeteer for dynamic content
curl -X POST http://localhost:3000/api/scrapper \
  -H "Content-Type: application/json" \
  -d '{"url": "https://spa-website.com/article", "usePuppeteer": true}'

# Bypass cache for fresh data
curl -X POST http://localhost:3000/api/scrapper \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com/article", "bypassCache": true}'
```

### Python

```python
import requests

# Basic scraping
response = requests.post('http://localhost:3000/api/scrapper',
    json={'url': 'https://example.com/article'})

data = response.json()
print(f"Title: {data['data']['title']}")
print(f"Content: {data['data']['content'][:200]}...")
```

## 🧠 How It Works

### 1. **Smart Content Detection**

The scraper uses multiple strategies to find article content:

- Semantic HTML selectors (`<article>`, `<main>`)
- Common CSS classes (`.article-body`, `.content`, `.post-content`)
- Fallback paragraph detection with quality filtering

### 2. **Advanced Content Filtering**

- **JavaScript Removal**: Filters out ad scripts, tracking codes, and embedded JavaScript
- **Ad Detection**: Removes advertisement containers and sponsored content
- **Navigation Cleanup**: Excludes headers, footers, sidebars, and navigation elements
- **Content Validation**: Ensures extracted text looks like actual article content

### 3. **Dual Engine Architecture**

- **Cheerio (Default)**: Fast static HTML parsing for most websites
- **Puppeteer (Fallback)**: Full browser rendering for JavaScript-heavy sites
- **Automatic Fallback**: Switches to Puppeteer if Cheerio fails or returns poor content

### 4. **Intelligent Caching**

- **URL Normalization**: Consistent caching keys
- **TTL Management**: 30-minute cache lifetime (configurable)
- **Memory Protection**: Maximum cache size with LRU eviction
- **Automatic Cleanup**: Periodic removal of expired entries

## ⚙️ Configuration

### Cache Settings

```javascript
const CACHE_CONFIG = {
  TTL: 30 * 60 * 1000, // 30 minutes
  MAX_SIZE: 100, // Maximum cached articles
  CLEANUP_INTERVAL: 5 * 60 * 1000, // Cleanup every 5 minutes
};
```

### Supported Websites

The scraper works with most websites including:

- News sites (CNN, BBC, Reuters, etc.)
- Blogs (Medium, WordPress, etc.)
- Documentation sites
- E-commerce product pages
- Social media posts
- And many more!

## 📊 Performance & Monitoring

### Cache Statistics

- Monitor cache hit/miss ratios
- Track cache size and expiration
- View performance metrics via GET endpoint

### Logging

- Request/response logging
- Cache operations
- Error tracking and fallback scenarios
- Performance timing

## 🛡️ Error Handling

The API provides detailed error information:

```json
{
  "error": "Failed to scrape article",
  "message": "Navigation failed: timeout",
  "cheerioError": "HTTP 403 Forbidden",
  "puppeteerError": "Page load timeout"
}
```

Common error scenarios:

- **403/Blocked**: Website blocking scraper user agents
- **Timeout**: Page load or navigation timeouts
- **No Content**: Article content not found or filtered out
- **Invalid URL**: Malformed or unreachable URLs

## 🚀 Deployment

### Docker (Recommended)

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
```

### Vercel

```bash
npm install -g vercel
vercel --prod
```

### Traditional Hosting

```bash
npm run build
npm start
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

## 📝 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🐛 Troubleshooting

### Puppeteer Issues

```bash
# Install Chrome manually
npx puppeteer browsers install chrome

# For Docker/Linux environments
apt-get update && apt-get install -y chromium-browser
```

### Memory Issues

- Adjust `CACHE_CONFIG.MAX_SIZE` for your environment
- Monitor cache statistics regularly
- Consider external caching (Redis) for production

### Content Quality

- Use `usePuppeteer: true` for JavaScript-heavy sites
- Adjust content selectors for specific websites
- Check `isValidArticleContent()` function for filtering logic

---

## 🌟 Star this repo if you find it helpful!

**Built with ❤️ using Next.js, Cheerio, and Puppeteer**
