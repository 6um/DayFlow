#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createDayflowMcpServer } from "../server/mcp-server.mjs";

// stdout belongs exclusively to MCP; diagnostics must go to stderr.
createDayflowMcpServer()
  .connect(new StdioServerTransport())
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
