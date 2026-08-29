# Design Document — Embeddable Widget & Lead-Capture Platform

## Problem
Website owners need a simple way to collect visitor leads without building a custom form and backend for every website. They should be able to configure a widget and embed it using one script tag.

## Solution
This project provides a multi-tenant platform where authenticated users create configurable lead-capture widgets. Each widget has a public embed script. Visitors can submit their details from any website, and submissions are validated, rate-limited, spam-filtered, enriched with approximate geo data, stored in PostgreSQL, and displayed to the owner in a dashboard.

## Users
- Widget owner: creates and manages widgets and views leads.
- Website visitor: sees the public widget and submits a lead.

## Core data model
- User: id, email, password_hash, created_at.
- Widget: id, owner_id, type, title, description, button_text, enabled, created_at.
- Submission: id, widget_id, name, email, message, ip_address, country, city, created_at.
- Rate-limit records or in-memory limiter: key, request count, expiration.

## API surface
- POST /auth/register
- POST /auth/login
- GET /widgets
- POST /widgets
- GET /widgets/:id
- PATCH /widgets/:id
- DELETE /widgets/:id
- GET /widgets/:id/config
- GET /widget.js?id=:id
- POST /submissions
- GET /dashboard/submissions
- GET /dashboard/stats

## Architecture
HTTP routes validate and authorize requests.
Services contain widget, submission, geo-enrichment, and notification logic.
Repositories access PostgreSQL.
Public submission requests pass through validation, spam checks, rate limiting, enrichment, persistence, and a non-blocking notification step.

## Non-goal
This project will not include a production CDN, custom domain, advanced visual form builder, payment system, or a polished marketing website.
