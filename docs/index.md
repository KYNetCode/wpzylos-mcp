# WPZylos MCP

> AI-powered code generation server for the WPZylos WordPress plugin framework.

## What You Get

- **79 Tools** -- Complete scaffolding, generation, validation, and analysis
- **16 Resources** -- Framework knowledge, architecture guides, API cookbook
- **14 Prompts** -- Guided workflows for plugin creation, auditing, migration
- **Blueprint Engine** -- Give a plugin spec, get production-ready code
- **Framework Intelligence** -- Reads actual source code for accurate generation

## Quick Start

Add to your AI editor (Cursor, VS Code, Claude Desktop):

```json
{
  "mcpServers": {
    "wpzylos": {
      "command": "node",
      "args": ["path/to/wpzylos-mcp/dist/index.js"],
      "env": {
        "WPZYLOS_ROOT": "D:/path/to/wpzylos"
      }
    }
  }
}
```

Then ask your AI:
> "Create a Contact Manager plugin using WPZylos framework with CRUD, REST API, and admin settings page"

The MCP handles the rest -- generating framework-correct code for every component.

## Documentation

- [Overview](overview.md) -- Architecture and how it works
- [Installation](installation.md) -- Setup and configuration
- [Usage](usage.md) -- Workflows and patterns
- [API Reference](api-reference.md) -- All tools, resources, prompts
- [Examples](examples.md) -- Real-world generation scenarios
- [Troubleshooting](troubleshooting.md) -- Common issues

## Related Packages

- [wpzylos-core](../../wpzylos-core/docs/index.md) -- Framework foundation
- [wpzylos-scaffold](../../wpzylos-scaffold/docs/index.md) -- Plugin template
- [wpzylos-routing](../../wpzylos-routing/docs/index.md) -- Routing layer
