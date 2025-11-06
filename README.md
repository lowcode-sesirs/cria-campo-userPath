# 🧭 pathScript — Extração e atualização de `userPath` no Firestore

**Tipo:** Callable Function (Firebase Functions v2)  
**Região:** `southamerica-east1`  
**Memória:** `1GiB`  
**Máx. instâncias:** `10`  
**Permissão:** apenas usuários com claim `admin: true`

---

## 📘 Sumário

- [Visão geral](#visão-geral)
- [Como funciona](#como-funciona)
- [Parâmetros da requisição](#parâmetros-da-requisição)
- [Resposta da função](#resposta-da-função)
- [Requisitos de segurança](#requisitos-de-segurança)
- [Exemplos de uso](#exemplos-de-uso)
  - [1) Firebase Web v9+](#1-firebase-web-v9)
  - [2) Insomnia / Postman](#2-insomnia--postman)
  - [3) Paginação manual](#3-paginação-manual)
- [Comportamento detalhado](#comportamento-detalhado)
- [Estrutura esperada dos documentos](#estrutura-esperada-dos-documentos)
- [Erros comuns](#erros-comuns)
- [Boas práticas de execução](#boas-práticas-de-execução)
- [Deploy](#deploy)
- [Auditoria e logs](#auditoria-e-logs)
- [FAQ](#faq)

---

## 🧩 Visão geral

A função **`pathScript`** percorre documentos da coleção `usuarios_documentos`, extrai o **userPath** a partir das URLs do Firebase Storage (`gs://...` ou `https://firebasestorage.googleapis.com/...`) e atualiza o campo `userPath` no Firestore.

Ela também suporta:
- **Dry Run**: simula a execução sem gravar alterações  
- **Paginação**: processa blocos (`batchSize`)  
- **Preferência de campo** (`caminhoImagem` ou `caminhoArquivo`)  
- **Varredura completa** (`fullScan`)  
- **Sobrescrita opcional** de valores existentes (`overrideExisting`)

---

## ⚙️ Como funciona

A função auxiliar `extrairUserPath(url)`:
- Remove o bucket de uma URL `gs://`  
- Decodifica o trecho `/o/<path>` de URLs `https://firebasestorage.googleapis.com/...`
- Retorna apenas o caminho relativo (ex.: `users/<uid>/uploads/doc.png`)

Os documentos são processados em blocos (`batchSize`) e atualizados em batch (`db.batch()`), com logs de quantos foram **atualizados**, **pulados** ou geraram **erro**.

---

## 📥 Parâmetros da requisição

| Campo | Tipo | Padrão | Descrição |
|-------|------|--------|------------|
| `batchSize` | number | `300` | Tamanho da página (1–500) |
| `cursor` | string \| null | `null` | ID do último doc processado (para continuar da próxima página) |
| `dryRun` | boolean | `true` | Simula a execução (não grava no banco) |
| `overrideExisting` | boolean | `false` | Sobrescreve `userPath` existente |
| `prefer` | `"imagem"` ou `"arquivo"` | `"imagem"` | Define prioridade de campo |
| `fullScan` | boolean | `false` | Processa toda a coleção (loop automático) |
| `returnAll` | boolean | `false` | Retorna todos os docs processados (ou apenas amostra) |

---

## 📤 Resposta da função

```json
{
  "collectionName": "usuarios_documentos",
  "totalProcessed": 300,
  "totalUpdated": 280,
  "totalSkipped": 20,
  "totalErrors": 0,
  "processedDocs": [
    { "id": "abc123", "userPath": "users/uidx/uploads/doc1.png" },
    { "id": "def456", "reason": "URL inválida ou ausente" }
  ]
}
```

---

## 🔐 Requisitos de segurança

- O chamador **deve estar autenticado**
- O token JWT deve conter o claim:
  ```json
  { "admin": true }
  ```
- Caso contrário:
  - `unauthenticated`: sem login
  - `permission-denied`: não é admin

---

## 🧠 Exemplos de uso

### 1) Firebase Web v9+

```ts
import { getFunctions, httpsCallable } from "firebase/functions";
import { getAuth } from "firebase/auth";

const functions = getFunctions(undefined, "southamerica-east1");
const pathScript = httpsCallable(functions, "pathScript");

async function runPathScript() {
  const auth = getAuth();
  await auth.currentUser?.getIdToken(true);

  const res = await pathScript({
    collectionName: "usuarios_documentos",
    batchSize: 300,
    dryRun: true,
    fullScan: false,
  });

  console.log(res.data);
}
```

---

### 2) Insomnia / Postman

**Endpoint:**
```
POST https://southamerica-east1-<seu_projeto>.cloudfunctions.net/pathScript
```

**Headers:**
```
Authorization: Bearer <ID_TOKEN>
Content-Type: application/json
```

**Body:**
```json
{
  "data": {
    "collectionName": "usuarios_documentos",
    "batchSize": 300,
    "dryRun": true,
    "fullScan": false,
    "prefer": "imagem"
  }
}
```

> Obtenha o `idToken` via `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=AIzaSyCRpbtyuJ3eRFbVUXLPJ5-ThpMn6lupqNQ`. **URL REFERENTE AO PROJETO INSDUSFACIL DEV**

**Body:**
```json
{
	"email": "Email de login do app/admin",
	"password": "Senha de login do app/admin",
	"returnSecureToken": true
}
```

---

### 3) Paginação manual

Use o campo `cursor` com o ID do último documento retornado para continuar a execução a partir dali:

```json
{
  "data": {
    "collectionName": "usuarios_documentos",
    "batchSize": 200,
    "cursor": "ultimoDocProcessado",
    "dryRun": false
  }
}
```

---

## 🔍 Comportamento detalhado

- **Dry run:** só conta alterações, sem gravar  
- **Override:** sobrescreve `userPath` existentes  
- **Preferência:** define se prioriza `caminhoImagem` ou `caminhoArquivo`  
- **Full scan:** processa todas as páginas até o fim da coleção  
- **Retorno:** lista resumida ou completa, dependendo de `returnAll`

---

## 🗃️ Estrutura esperada dos documentos

```json
{
  "caminhoImagem": "https://firebasestorage.googleapis.com/v0/b/app/o/users%2Fuid%2Fuploads%2Ffoto.png?alt=media",
  "caminhoArquivo": "gs://app.appspot.com/users/uid/uploads/doc.pdf",
  "userPath": "users/uid/uploads/doc.pdf"
}
```

---

## ⚠️ Erros comuns

| Erro | Causa | Solução |
|------|--------|----------|
| `unauthenticated` | Usuário não logado | Autenticar antes de chamar |
| `permission-denied` | Falta claim admin | Adicionar claim `"admin": true` via Cloud Function |
| `Data cannot be encoded in JSON: NaN` | Inconsistência na soma dos contadores (`errorsCount` vs `errosCount`) | Corrigir variável no código (`totalErrors += page.errosCount`) |
| `URL inválida ou ausente` | Campo vazio ou formato incorreto | Verificar campos `caminhoImagem`/`caminhoArquivo` |

---

## 💡 Boas práticas de execução

- Sempre comece com:
  ```json
  "dryRun": true
  ```
  para simular.
- Execute com `fullScan: true` somente após validar.  
- Use `overrideExisting: false` para preservar valores antigos.  
- Armazene logs de execução se precisar de rastreabilidade.

---

## 🚀 Deploy

```bash
firebase deploy --only functions:pathScript
```

> Antes do deploy, verifique se o alias do projeto está correto:
```bash
firebase use <alias>
```

---

## 🪵 Auditoria e logs

- Logs disponíveis no **Google Cloud Logging**  
- Para histórico completo, você pode salvar um resumo da execução no Firestore:
  ```js
  db.collection("auditoria/pathScriptExecucoes").add({
    autor: context.auth.uid,
    data: admin.firestore.FieldValue.serverTimestamp(),
    params: request.data,
    resultados: { totalProcessed, totalUpdated, totalSkipped, totalErrors }
  });
  ```

---

## ❓ FAQ

**🟢 Como testar localmente?**  
Use o emulador:
```bash
firebase emulators:start --only functions
```
e chame via `http://localhost:5001/<seu-projeto>/southamerica-east1/pathScript`.

**🟢 Posso executar por etapas?**  
Sim — use `batchSize` menor (100–300) e passe o `cursor` para continuar de onde parou.

**🟢 É seguro deixar fullScan rodando?**  
Sim, mas evite em coleções muito grandes sem `dryRun`.  
Ela faz leitura e escrita em lotes de até 500 docs por iteração.

---
