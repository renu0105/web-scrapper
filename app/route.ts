import { NextResponse } from "next/server";
import * as cheerio from "cheerio";
import puppeteer from "puppeteer";

// Interface for scraper response
interface ScrapedArticle {
  title: string;
  description: string;
  content: string;
  author?: string;
  publishedDate?: string;
  imageUrl?: string;
  source: string;
  url: string;
  wordCount: number;
  readingTime: number;
}

// Interface for request body
interface ScrapeRequest {
  url: string;
  usePuppeteer?: boolean; // Option to force puppeteer for dynamic content
  bypassCache?: boolean; // Option to bypass cache and force fresh scraping
}

// Interface for cache entry
interface CacheEntry {
  data: ScrapedArticle;
  timestamp: number;
  expiresAt: number;
}

// Cache configuration
const CACHE_CONFIG = {
  TTL: 30 * 60 * 1000, // 30 minutes in milliseconds
  MAX_SIZE: 100, // Maximum number of cached entries
  CLEANUP_INTERVAL: 5 * 60 * 1000, // Cleanup every 5 minutes
};

// In-memory cache using Map
const articleCache = new Map<string, CacheEntry>();

// Cache management functions
function getCacheKey(url: string): string {
  // Normalize URL to ensure consistent caching
  try {
    const urlObj = new URL(url);
    return urlObj.href.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

function isExpired(entry: CacheEntry): boolean {
  return Date.now() > entry.expiresAt;
}

function getCachedArticle(url: string): ScrapedArticle | null {
  const cacheKey = getCacheKey(url);
  const entry = articleCache.get(cacheKey);

  if (!entry) {
    return null;
  }

  if (isExpired(entry)) {
    articleCache.delete(cacheKey);
    return null;
  }

  console.log(`Cache HIT for: ${url}`);
  return entry.data;
}

function setCachedArticle(url: string, data: ScrapedArticle): void {
  const cacheKey = getCacheKey(url);
  const now = Date.now();

  const entry: CacheEntry = {
    data,
    timestamp: now,
    expiresAt: now + CACHE_CONFIG.TTL,
  };

  // If cache is at max size, remove oldest entry
  if (articleCache.size >= CACHE_CONFIG.MAX_SIZE) {
    const oldestKey = articleCache.keys().next().value;
    if (oldestKey) {
      articleCache.delete(oldestKey);
    }
  }

  articleCache.set(cacheKey, entry);
  console.log(
    `Cache SET for: ${url} (expires in ${CACHE_CONFIG.TTL / 1000 / 60} minutes)`
  );
}

function clearExpiredEntries(): void {
  let removedCount = 0;
  for (const [key, entry] of articleCache.entries()) {
    if (isExpired(entry)) {
      articleCache.delete(key);
      removedCount++;
    }
  }

  if (removedCount > 0) {
    console.log(`Cache cleanup: removed ${removedCount} expired entries`);
  }
}

function getCacheStats(): {
  size: number;
  maxSize: number;
  ttlMinutes: number;
} {
  return {
    size: articleCache.size,
    maxSize: CACHE_CONFIG.MAX_SIZE,
    ttlMinutes: CACHE_CONFIG.TTL / 1000 / 60,
  };
}

// Setup periodic cache cleanup
setInterval(clearExpiredEntries, CACHE_CONFIG.CLEANUP_INTERVAL);

// Helper function to clean text content
function cleanText(text: string): string {
  let cleaned = text;

  // Remove unwanted patterns first
  UNWANTED_PATTERNS.forEach((pattern) => {
    cleaned = cleaned.replace(pattern, "");
  });

  // Remove extra whitespace and normalize line breaks
  cleaned = cleaned.replace(/\s+/g, " ").replace(/\n+/g, "\n").trim();

  // Remove lines that look like code or ads
  cleaned = cleaned
    .split("\n")
    .filter((line) => {
      const trimmedLine = line.trim();

      // Skip empty lines
      if (!trimmedLine) return false;

      // Skip lines that look like JavaScript/code
      if (
        trimmedLine.includes("var ") ||
        trimmedLine.includes("function(") ||
        trimmedLine.includes("document.") ||
        trimmedLine.includes("window.") ||
        trimmedLine.includes("AdButler") ||
        trimmedLine.includes("servedbyadbutler") ||
        trimmedLine.includes("placement_")
      ) {
        return false;
      }

      // Skip lines that are mostly special characters or numbers
      if (/^[\d\s\W]{10,}$/.test(trimmedLine)) {
        return false;
      }

      // Skip very short lines unless they are meaningful
      if (trimmedLine.length < 20 && !/^[A-Z]/.test(trimmedLine)) {
        return false;
      }

      return true;
    })
    .join("\n")
    .trim();

  return cleaned;
}

// Helper function to check if content looks like actual article text
function isValidArticleContent(text: string): boolean {
  if (!text || text.length < 100) return false;

  // Check for code-like patterns
  const codePatterns = [
    /var\s+\w+/,
    /function\s*\(/,
    /document\./,
    /window\./,
    /\.createElement/,
    /\.getElementById/,
    /AdButler/,
    /placement_\d+/,
  ];

  const codeCount = codePatterns.reduce((count, pattern) => {
    return count + (pattern.test(text) ? 1 : 0);
  }, 0);

  // If more than 2 code patterns are found, it's likely not article content
  if (codeCount > 2) return false;

  // Check ratio of letters to special characters
  const letters = text.match(/[a-zA-Z]/g)?.length || 0;
  const specialChars = text.match(/[^a-zA-Z\s]/g)?.length || 0;

  // Good article content should have more letters than special characters
  return letters > specialChars;
}

// Helper function to calculate reading time
function calculateReadingTime(text: string): number {
  const wordsPerMinute = 200;
  const words = text.split(/\s+/).length;
  return Math.ceil(words / wordsPerMinute);
}

// Generic selectors for common article elements
const ARTICLE_SELECTORS = {
  title: [
    "h1",
    '[data-testid="headline"]',
    ".headline",
    ".article-title",
    ".post-title",
    ".entry-title",
    ".post-headline", // Business Insider specific
    '[data-module="ArticleHeader"] h1', // Business Insider specific
    "title",
  ],
  content: [
    '[data-testid="ArticleBody"]',
    ".article-body",
    ".post-content",
    ".entry-content",
    ".content-lock-content", // Business Insider specific
    ".post-content-body", // Business Insider specific
    '[data-module="ArticleBody"]', // Business Insider specific
    ".article-text",
    ".story-body",
    ".article-content",
    ".main-content article",
    "article .content",
    "main article",
    "article", // Only use article tag if it contains paragraphs
    "main p", // Paragraphs in main content
  ],
  description: [
    'meta[name="description"]',
    'meta[property="og:description"]',
    ".article-summary",
    ".excerpt",
    ".lead",
  ],
  author: [
    '[data-testid="author"]',
    ".author",
    ".byline",
    'meta[name="author"]',
    ".article-author",
  ],
  publishedDate: [
    'meta[property="article:published_time"]',
    'meta[name="article:published_time"]',
    "time[datetime]",
    ".publish-date",
    ".article-date",
  ],
  image: [
    'meta[property="og:image"]',
    ".hero-image img",
    ".article-image img",
    ".featured-image img",
    "article img",
  ],
};

// Selectors and patterns to exclude from content extraction
const EXCLUDE_SELECTORS = [
  "script",
  "style",
  "nav",
  "header",
  "footer",
  ".advertisement",
  ".ad",
  ".ads",
  ".social-share",
  ".newsletter",
  ".subscription",
  ".related-articles",
  ".comments",
  ".sidebar",
  ".widget",
  ".promo",
  ".banner",
  '[class*="ad-"]',
  '[id*="ad-"]',
  '[class*="advertisement"]',
  '[class*="sponsor"]',
  "[data-ad]",
  ".plc366606", // Specific ad classes from the example
  ".plc452518",
  ".plc452519",
  ".plc607465",
  ".plc607472",
  ".plc607473",
];

// Patterns to detect and remove unwanted content
const UNWANTED_PATTERNS = [
  // JavaScript variables and ad code
  /var\s+\w+\s*=\s*window\.\w+.*?;/g,
  /window\.\w+.*?;/g,
  /document\.write.*?;/g,
  /AdButler.*?;/g,
  /servedbyadbutler\.com.*?;/g,

  // Ad-related text patterns
  /Ad\s+discliamer/gi,
  /placement_\d+_/g,
  /click:["']CLICK_MACRO_PLACEHOLDER["']/gi,

  // Script-like patterns
  /\bvar\s+\w+\s*=.*?;/g,
  /function\s*\(.*?\)\s*\{.*?\}/g,
  /\.addEventListener\s*\(.*?\)/g,
  /document\.querySelector.*?;/g,
  /getElementsByTagName.*?;/g,

  // URL patterns that look like tracking/ads
  /https?:\/\/[^\s]*adbutler[^\s]*/gi,
  /https?:\/\/[^\s]*\.ads\.[^\s]*/gi,
];

// Scrape with Cheerio (for static content)
async function scrapeWithCheerio(url: string): Promise<ScrapedArticle> {
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  // Extract title
  let title = "";
  for (const selector of ARTICLE_SELECTORS.title) {
    const element = $(selector).first();
    if (element.length && element.text().trim()) {
      title = cleanText(element.text());
      break;
    }
  }

  // Extract content
  let content = "";
  let bestContent = "";

  for (const selector of ARTICLE_SELECTORS.content) {
    const elements = $(selector);
    if (elements.length) {
      let selectorContent = "";

      // Remove unwanted elements before extracting text
      elements.each((_, element) => {
        const $element = $(element);

        // Remove unwanted child elements
        EXCLUDE_SELECTORS.forEach((excludeSelector) => {
          $element.find(excludeSelector).remove();
        });
      });

      // Try different approaches for content extraction
      if (selector === "main p") {
        // For paragraph fallback, only get paragraphs that seem to be article content
        selectorContent = elements
          .filter((_, el) => {
            const $el = $(el);
            const text = $el.text().trim();
            const parent = $el.parent();

            // Skip paragraphs that are too short or in unwanted areas
            if (text.length < 30) return false;

            // Skip if parent has unwanted classes
            const parentClass = parent.attr("class") || "";
            const parentId = parent.attr("id") || "";

            if (
              parentClass.includes("ad") ||
              parentClass.includes("sidebar") ||
              parentClass.includes("nav") ||
              parentClass.includes("footer") ||
              parentId.includes("ad")
            ) {
              return false;
            }

            // Skip if text looks like code or ads
            return isValidArticleContent(text);
          })
          .map((_, el) => $(el).text())
          .get()
          .join("\n");
      } else {
        // For specific content selectors, get all text after cleanup
        selectorContent = elements
          .map((_, el) => {
            const text = $(el).text();
            return isValidArticleContent(text) ? text : "";
          })
          .get()
          .filter((text) => text.length > 0)
          .join("\n");
      }

      selectorContent = cleanText(selectorContent);

      // Keep track of the best content found so far
      if (
        selectorContent.length > bestContent.length &&
        isValidArticleContent(selectorContent)
      ) {
        bestContent = selectorContent;
      }

      // If we found substantial, valid content, use it
      if (
        selectorContent.trim().length > 300 &&
        isValidArticleContent(selectorContent)
      ) {
        content = selectorContent;
        break;
      }
    }
  }

  // If no substantial content was found, use the best we found if it's valid
  if (
    !content &&
    bestContent.length > 100 &&
    isValidArticleContent(bestContent)
  ) {
    content = bestContent;
  }

  // Final fallback: try to extract from article tag or main content area
  if (!content || content.length < 200) {
    const fallbackSelectors = [
      "article",
      "main",
      '[role="main"]',
      ".main-content",
      "#main-content",
    ];

    for (const fallbackSelector of fallbackSelectors) {
      const fallbackElement = $(fallbackSelector);
      if (fallbackElement.length) {
        // Remove unwanted elements first
        EXCLUDE_SELECTORS.forEach((excludeSelector) => {
          fallbackElement.find(excludeSelector).remove();
        });

        const fallbackText = fallbackElement
          .find("p")
          .filter((_, el) => {
            const text = $(el).text().trim();
            return text.length > 30 && isValidArticleContent(text);
          })
          .map((_, el) => $(el).text())
          .get()
          .join("\n");

        const cleanedFallback = cleanText(fallbackText);
        if (
          cleanedFallback.length > content.length &&
          cleanedFallback.length > 200 &&
          isValidArticleContent(cleanedFallback)
        ) {
          content = cleanedFallback;
          break;
        }
      }
    }
  }

  // Extract description
  let description = "";
  for (const selector of ARTICLE_SELECTORS.description) {
    if (selector.includes("meta")) {
      const metaContent = $(selector).attr("content");
      if (metaContent) {
        description = cleanText(metaContent);
        break;
      }
    } else {
      const element = $(selector).first();
      if (element.length && element.text().trim()) {
        description = cleanText(element.text());
        break;
      }
    }
  }

  // Extract author
  let author = "";
  for (const selector of ARTICLE_SELECTORS.author) {
    if (selector.includes("meta")) {
      const metaContent = $(selector).attr("content");
      if (metaContent) {
        author = cleanText(metaContent);
        break;
      }
    } else {
      const element = $(selector).first();
      if (element.length && element.text().trim()) {
        author = cleanText(element.text());
        break;
      }
    }
  }

  // Extract published date
  let publishedDate = "";
  for (const selector of ARTICLE_SELECTORS.publishedDate) {
    if (selector.includes("meta")) {
      const metaContent = $(selector).attr("content");
      if (metaContent) {
        publishedDate = metaContent;
        break;
      }
    } else {
      const element = $(selector).first();
      const datetime = element.attr("datetime") || element.text().trim();
      if (datetime) {
        publishedDate = datetime;
        break;
      }
    }
  }

  // Extract image URL
  let imageUrl = "";
  for (const selector of ARTICLE_SELECTORS.image) {
    if (selector.includes("meta")) {
      const metaContent = $(selector).attr("content");
      if (metaContent) {
        imageUrl = metaContent;
        break;
      }
    } else {
      const element = $(selector).first();
      const src = element.attr("src");
      if (src) {
        imageUrl = src;
        break;
      }
    }
  }

  // Get source domain
  const source = new URL(url).hostname;

  // Calculate metrics
  const wordCount = content.split(/\s+/).length;
  const readingTime = calculateReadingTime(content);

  return {
    title,
    description,
    content,
    author,
    publishedDate,
    imageUrl,
    source,
    url,
    wordCount,
    readingTime,
  };
}

// Scrape with Puppeteer (for dynamic content)
async function scrapeWithPuppeteer(url: string): Promise<ScrapedArticle> {
  let browser;
  try {
    browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-accelerated-2d-canvas",
        "--no-first-run",
        "--no-zygote",
        "--disable-gpu",
        "--disable-web-security",
        "--disable-features=TranslateUI",
        "--disable-ipc-flooding-protection",
      ],
      timeout: 60000,
    });

    const page = await browser.newPage();

    // Set longer timeout for page operations
    page.setDefaultTimeout(60000);
    page.setDefaultNavigationTimeout(60000);

    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
    );

    // Set viewport to avoid mobile layout
    await page.setViewport({ width: 1280, height: 720 });

    try {
      // Navigate with better error handling
      await page.goto(url, {
        waitUntil: ["load", "domcontentloaded"],
        timeout: 60000,
      });

      // Wait for content to load - try multiple strategies
      try {
        await page.waitForSelector("body", { timeout: 10000 });
      } catch (e) {
        console.log("Body selector timeout, continuing...");
      }

      // Additional wait for dynamic content
      await new Promise((resolve) => setTimeout(resolve, 3000));
    } catch (navigationError) {
      console.error("Navigation failed:", navigationError);
      throw new Error(
        `Navigation failed: ${
          navigationError instanceof Error
            ? navigationError.message
            : "Unknown navigation error"
        }`
      );
    }

    const scrapedData = await page.evaluate(
      (selectors, excludeSelectors, unwantedPatterns) => {
        const cleanText = (text: string): string => {
          let cleaned = text;

          // Remove unwanted patterns
          unwantedPatterns.forEach((pattern: string) => {
            const regex = new RegExp(pattern, "gi");
            cleaned = cleaned.replace(regex, "");
          });

          // Normalize whitespace
          cleaned = cleaned.replace(/\s+/g, " ").replace(/\n+/g, "\n").trim();

          // Remove lines that look like code or ads
          cleaned = cleaned
            .split("\n")
            .filter((line) => {
              const trimmedLine = line.trim();

              if (!trimmedLine) return false;

              // Skip code-like lines
              if (
                trimmedLine.includes("var ") ||
                trimmedLine.includes("function(") ||
                trimmedLine.includes("document.") ||
                trimmedLine.includes("window.") ||
                trimmedLine.includes("AdButler") ||
                trimmedLine.includes("servedbyadbutler") ||
                trimmedLine.includes("placement_")
              ) {
                return false;
              }

              // Skip lines with mostly special characters
              if (/^[\d\s\W]{10,}$/.test(trimmedLine)) {
                return false;
              }

              // Skip very short lines unless they start with capital
              if (trimmedLine.length < 20 && !/^[A-Z]/.test(trimmedLine)) {
                return false;
              }

              return true;
            })
            .join("\n")
            .trim();

          return cleaned;
        };

        const isValidArticleContent = (text: string): boolean => {
          if (!text || text.length < 100) return false;

          // Check for code patterns
          const codePatterns = [
            /var\s+\w+/,
            /function\s*\(/,
            /document\./,
            /window\./,
            /\.createElement/,
            /AdButler/,
            /placement_\d+/,
          ];

          const codeCount = codePatterns.reduce((count, pattern) => {
            return count + (pattern.test(text) ? 1 : 0);
          }, 0);

          if (codeCount > 2) return false;

          // Check letter to special char ratio
          const letters = text.match(/[a-zA-Z]/g)?.length || 0;
          const specialChars = text.match(/[^a-zA-Z\s]/g)?.length || 0;

          return letters > specialChars;
        };

        // Remove unwanted elements from the page first
        excludeSelectors.forEach((selector: string) => {
          const elements = document.querySelectorAll(selector);
          elements.forEach((el) => el.remove());
        });

        // Extract title
        let title = "";
        for (const selector of selectors.title) {
          const element = document.querySelector(selector);
          if (element && element.textContent?.trim()) {
            title = cleanText(element.textContent);
            break;
          }
        }

        // Extract content
        let content = "";
        let bestContent = "";
        for (const selector of selectors.content) {
          const elements = document.querySelectorAll(selector);
          if (elements.length) {
            let selectorContent = "";

            if (selector === "main p") {
              // Filter paragraphs for quality content
              const paragraphs = Array.from(elements).filter((el) => {
                const text = el.textContent?.trim() || "";
                return text.length > 30 && isValidArticleContent(text);
              });
              selectorContent = paragraphs
                .map((el) => el.textContent || "")
                .join("\n");
            } else {
              selectorContent = Array.from(elements)
                .map((el) => el.textContent || "")
                .filter((text) => isValidArticleContent(text))
                .join("\n");
            }

            selectorContent = cleanText(selectorContent);

            if (
              selectorContent.length > bestContent.length &&
              isValidArticleContent(selectorContent)
            ) {
              bestContent = selectorContent;
            }

            if (
              selectorContent.trim().length > 300 &&
              isValidArticleContent(selectorContent)
            ) {
              content = selectorContent;
              break;
            }
          }
        }

        // Use best content if no substantial content found
        if (
          !content &&
          bestContent.length > 100 &&
          isValidArticleContent(bestContent)
        ) {
          content = bestContent;
        }

        // Extract description
        let description = "";
        for (const selector of selectors.description) {
          if (selector.includes("meta")) {
            const metaElement = document.querySelector(
              selector
            ) as HTMLMetaElement;
            if (metaElement?.content) {
              description = cleanText(metaElement.content);
              break;
            }
          } else {
            const element = document.querySelector(selector);
            if (element && element.textContent?.trim()) {
              description = cleanText(element.textContent);
              break;
            }
          }
        }

        // Extract author
        let author = "";
        for (const selector of selectors.author) {
          if (selector.includes("meta")) {
            const metaElement = document.querySelector(
              selector
            ) as HTMLMetaElement;
            if (metaElement?.content) {
              author = cleanText(metaElement.content);
              break;
            }
          } else {
            const element = document.querySelector(selector);
            if (element && element.textContent?.trim()) {
              author = cleanText(element.textContent);
              break;
            }
          }
        }

        // Extract published date
        let publishedDate = "";
        for (const selector of selectors.publishedDate) {
          if (selector.includes("meta")) {
            const metaElement = document.querySelector(
              selector
            ) as HTMLMetaElement;
            if (metaElement?.content) {
              publishedDate = metaElement.content;
              break;
            }
          } else {
            const element = document.querySelector(selector) as HTMLTimeElement;
            const datetime =
              element?.getAttribute("datetime") || element?.textContent?.trim();
            if (datetime) {
              publishedDate = datetime;
              break;
            }
          }
        }

        // Extract image URL
        let imageUrl = "";
        for (const selector of selectors.image) {
          if (selector.includes("meta")) {
            const metaElement = document.querySelector(
              selector
            ) as HTMLMetaElement;
            if (metaElement?.content) {
              imageUrl = metaElement.content;
              break;
            }
          } else {
            const element = document.querySelector(
              selector
            ) as HTMLImageElement;
            if (element?.src) {
              imageUrl = element.src;
              break;
            }
          }
        }

        return {
          title,
          description,
          content,
          author,
          publishedDate,
          imageUrl,
        };
      },
      ARTICLE_SELECTORS,
      EXCLUDE_SELECTORS,
      UNWANTED_PATTERNS.map((p) => p.source)
    );

    const source = new URL(url).hostname;
    const wordCount = scrapedData.content.split(/\s+/).length;
    const readingTime = calculateReadingTime(scrapedData.content);

    return {
      ...scrapedData,
      source,
      url,
      wordCount,
      readingTime,
    };
  } catch (error) {
    console.error("Error during page evaluation:", error);
    throw error;
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

// Main scraping function
async function scrapeArticle(
  url: string,
  usePuppeteer: boolean = false,
  bypassCache: boolean = false
): Promise<ScrapedArticle> {
  // Check cache first (unless bypassed)
  if (!bypassCache) {
    const cachedResult = getCachedArticle(url);
    if (cachedResult) {
      return cachedResult;
    }
  }

  let cheerioError: Error | null = null;
  let puppeteerError: Error | null = null;
  let scrapedResult: ScrapedArticle;

  // First try with Cheerio (faster)
  if (!usePuppeteer) {
    try {
      const result = await scrapeWithCheerio(url);
      console.log(
        `Cheerio extraction results - Title: "${result.title}", Content length: ${result.content.length}`
      );

      // If we got meaningful content, cache and return it
      if (
        result.title &&
        result.content &&
        result.content.length > 100 &&
        isValidArticleContent(result.content)
      ) {
        setCachedArticle(url, result);
        return result;
      }
      // If we have a title but no valid content, try puppeteer
      if (
        result.title &&
        (!result.content ||
          result.content.length < 100 ||
          !isValidArticleContent(result.content))
      ) {
        console.log(
          "Cheerio found title but insufficient/invalid content, trying Puppeteer"
        );
      } else {
        console.log("Cheerio returned insufficient data, trying Puppeteer");
      }
    } catch (error) {
      cheerioError = error instanceof Error ? error : new Error(String(error));
      console.log(
        "Cheerio failed, falling back to Puppeteer:",
        cheerioError.message
      );
    }
  }

  // Try Puppeteer for dynamic content
  try {
    scrapedResult = await scrapeWithPuppeteer(url);

    // Cache the successful result
    setCachedArticle(url, scrapedResult);

    return scrapedResult;
  } catch (error) {
    puppeteerError = error instanceof Error ? error : new Error(String(error));
    console.error("Puppeteer failed:", puppeteerError.message);

    // If both failed, provide a detailed error message
    let errorMessage = `Failed to scrape ${url}`;
    if (cheerioError && puppeteerError) {
      errorMessage += `\nCheerio error: ${cheerioError.message}\nPuppeteer error: ${puppeteerError.message}`;
    } else if (puppeteerError) {
      errorMessage += `\nPuppeteer error: ${puppeteerError.message}`;
    }

    // If Puppeteer failed due to Chrome issues, suggest installing Chrome
    if (puppeteerError.message.includes("Could not find Chrome")) {
      errorMessage +=
        "\n\nTo fix this, run: npx puppeteer browsers install chrome";
    }

    throw new Error(errorMessage);
  }
}

export async function POST(request: Request) {
  try {
    const body: ScrapeRequest = await request.json();

    if (!body.url) {
      return NextResponse.json({ error: "URL is required" }, { status: 400 });
    }

    // Validate URL
    try {
      new URL(body.url);
    } catch {
      return NextResponse.json(
        { error: "Invalid URL format" },
        { status: 400 }
      );
    }

    const scrapedArticle = await scrapeArticle(
      body.url,
      body.usePuppeteer || false,
      body.bypassCache || false
    );

    // Include cache stats in response for debugging
    const cacheStats = getCacheStats();

    return NextResponse.json({
      success: true,
      data: scrapedArticle,
      cacheStats,
    });
  } catch (error) {
    console.error("Scraping error:", error);
    return NextResponse.json(
      {
        error: "Failed to scrape article",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const cacheStats = getCacheStats();

  return NextResponse.json({
    message: "Web Scraper API with Caching - Use POST with URL and options",
    endpoints: {
      POST: {
        description: "Scrape an article from a given URL with caching support",
        body: {
          url: "string (required) - The URL of the article to scrape",
          usePuppeteer:
            "boolean (optional) - Force use of Puppeteer for dynamic content",
          bypassCache:
            "boolean (optional) - Bypass cache and force fresh scraping",
        },
      },
    },
    caching: {
      enabled: true,
      ttlMinutes: cacheStats.ttlMinutes,
      currentCacheSize: cacheStats.size,
      maxCacheSize: cacheStats.maxSize,
      description:
        "Articles are cached in memory to improve performance. Cache expires automatically.",
    },
    cacheStats,
  });
}
