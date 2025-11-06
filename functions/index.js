const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");

const admin = require("firebase-admin");
admin.initializeApp();

setGlobalOptions({ maxInstances: 10, region: "southamerica-east1", memory: "1GiB" });

const db = admin.firestore();

// Função para extrair o userPath de uma URL
function extrairUserPath(url) {
  if (!url || typeof url !== 'string') return null;

  // Extrai o userPath de URLs gs:// do Firebase Storage
  if (url.startsWith("gs://")) {
    const partes = url.replace("gs://", "").split("/");
    if (partes.length < 2) return null; // Verifica se há pelo menos bucket e userPath
    return partes.slice(1).join("/"); // Remove o bucket

  }

  // Extrai o userPath de URLs HTTP/HTTPS do Firebase Storage
  const m = url.match(/\/o\/([^?]+)/);
  if (!m) return null;

  return decodeURIComponent(m[1]);
}

async function processarPagina({
  collectionName,
  batchSize,
  cursor,
  prefer,
  dryRun,
  overrideExisting
}) {
  let query = db
    .collection(collectionName)
    .orderBy("__name__")
    .limit(batchSize);
  if (cursor) query = query.startAfter(cursor);

  const snapshot = await query.get();

  let updatesCount = 0;
  let skippedCount = 0;
  let errosCount = 0;
  const processedDocs = [];
  const toWrite = [];

  for (const doc of snapshot.docs) {
    try {
      const data = doc.data();
      const jaTem = typeof data.userPath === 'string' && data.userPath.length > 0;

      if (jaTem && !overrideExisting) {
        skippedCount++;
        processedDocs.push({ id: doc.id, reason: 'userPath já existe' });
        continue;
      }

      const campos = (prefer === "imagem")
        ? ['caminhoImagem', 'caminhoArquivo']
        : ['caminhoArquivo', 'caminhoImagem'];

      const url = data[campos[0]] || data[campos[1]] || null;
      const extraido = extrairUserPath(url);

      if (!extraido) {
        skippedCount++;
        processedDocs.push({ id: doc.id, reason: 'URL inválida ou ausente' });
        continue;
      }

      toWrite.push({ docRef: doc.ref, userPath: extraido });
      updatesCount++;
      processedDocs.push({ id: doc.id, userPath: extraido });
    } catch (error) {
      errosCount++;
      processedDocs.push({ id: doc.id, reason: `Erro: ${error.message}` });
    }
  }

  // Commit se não for dryRun e houver algo para escrever
  if (!dryRun && toWrite.length > 0) {
    const batch = db.batch();
    for (const { docRef, userPath } of toWrite) {
      batch.update(docRef, { userPath });
    }
    await batch.commit();
  }

  const lastDoc = snapshot.docs[snapshot.docs.length - 1];
  const nextCursor = lastDoc ? lastDoc.id : null;

  return {
    processesCount: Number(snapshot.size) || 0,
    updatesCount: Number(updatesCount) || 0,
    skippedCount: Number(skippedCount) || 0,
    errosCount: Number(errosCount) || 0,
    nextCursor: nextCursor || null,
    processedDocs
  }
};


exports.pathScript = onCall(async (request) => {
  const auth = request.auth;
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Usuário não autenticado.');
  }

  const isAdmin = auth.token.admin === true;
  if (!isAdmin) {
    throw new HttpsError('permission-denied', 'Usuário não possui permissão de administrador.');
  }

  const collectionName = "usuarios_documentos";
  
  const {
    batchSize = 300,
    cursor = null, // cursor para paginação
    dryRun = true, // se true, não grava alterações no banco
    overrideExisting = false,
    prefer = "imagem",
    fullScan = false, // se true, processa todas as páginas; se false, apenas uma página
    returnAll = false, // se true, retorna todos os docs processados; se false, retorna apenas os primeiros 100
  } = request.data || {};

  const size = Math.min(Math.max(Number(batchSize) || 300, 1), 500);

  let totalProcessed = 0;
  let totalUpdated = 0;
  let totalSkipped = 0;
  let totalErrors = 0;
  let nextCursor = cursor || null;
  const allProcessedDocs = [];

  if (fullScan) {
    while (true) {
      const page = await processarPagina({
        collectionName,
        batchSize: size,
        cursor: nextCursor,
        prefer,
        dryRun,
        overrideExisting
      });

      totalProcessed += page.processesCount;
      totalUpdated += page.updatesCount;
      totalSkipped += page.skippedCount;
      totalErrors += page.errorsCount;
      nextCursor = page.nextCursor;

      if (returnAll) {
        allProcessedDocs.push(...page.processedDocs);
      } else {
        // Armazena apenas os primeiros 100 documentos processados
        if (allProcessedDocs.length < 100) {
          const faltam = 100 - allProcessedDocs.length;
          allProcessedDocs.push(...page.processedDocs.slice(0, faltam));
        }
      }

      if (!page.nextCursor) {
        nextCursor = null;
        break;
      }
      nextCursor = page.nextCursor;

    }
  } else {
    // Processa apenas uma página
    const page = await processarPagina({
      collectionName,
      batchSize: size,
      cursor: nextCursor,
      prefer,
      dryRun,
      overrideExisting
    });

    totalProcessed += page.processesCount;
    totalUpdated += page.updatesCount;
    totalSkipped += page.skippedCount;
    totalErrors += page.errorsCount;
    nextCursor = page.nextCursor;

    if (returnAll) {
      allProcessedDocs.push(...page.processedDocs);
    } else {
      // Armazena apenas os primeiros 20 documentos processados
      allProcessedDocs.push(...page.processedDocs.slice(0, 20));
    }
  }

  return {
    collectionName,
    totalProcessed,
    totalUpdated: Number(totalUpdated) || 0,
    totalSkipped: Number(totalSkipped) || 0,
    totalErrors: Number(totalErrors) || 0,
    processedDocs: allProcessedDocs,
  };
});
