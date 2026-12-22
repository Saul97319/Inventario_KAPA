# ADR 0001 — Monolito modular React + FastAPI + Supabase

**Estado:** aceptada · **Fecha:** 2026-12-21

- SPA React/TypeScript/Vite, API FastAPI y PostgreSQL de Supabase. React usa supabase-js **solo** para Auth; todo dato de negocio pasa por FastAPI.
- **Estrategia síncrona** en el backend (SQLAlchemy síncrono + psycopg3 + endpoints `def`, que FastAPI ejecuta en threadpool). Es más simple de razonar con bloqueos y suficiente para 10 usuarios concurrentes.
- **TypeScript 6.0 en lugar de 7.1:** `typescript-eslint` 8.77 declara `typescript >=4.8.4 <6.1.0`. Se prefiere conservar el lint con información de tipos.
- **Python 3.12** (3.14 está instalado en el equipo, pero 3.12 tiene la cobertura de ruedas binarias más amplia).
- El rate limit y la caché de URLs firmadas viven en memoria: la API debe ejecutarse con **un solo proceso**. Si se escala horizontalmente hay que mover ambos a un almacén compartido.
