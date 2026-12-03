import "dotenv/config";
import { randomUUID } from "node:crypto";
import mysql, { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import type { DadosDespesa, Despesa, Usuario } from "../src/types.ts";

const host = process.env.DB_HOST;
const usuario = process.env.DB_USER;
const banco = process.env.DB_NAME;
if (!host || !usuario || !banco) {
  throw new Error("Defina DB_HOST, DB_USER e DB_NAME no arquivo .env.");
}

export const pool = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT ?? 3306),
  user: usuario,
  password: process.env.DB_PASSWORD ?? "",
  database: banco,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  timezone: "Z",
  dateStrings: true,
  decimalNumbers: true,
});

type UsuarioLinha = RowDataPacket & {
  id: string;
  nomeCompleto: string;
  email: string;
  telefone: string;
  cpf: string;
  senhaHash: string;
  criadoEm: string;
};

type DespesaLinha = RowDataPacket & {
  id: string;
  usuarioId: string;
  titulo: string;
  valor: number;
  categoria: Despesa["categoria"];
  data: string;
};

function converterDataHoraParaMysql(valorIso: string): string {
  return valorIso.replace("T", " ").replace(/Z$/, "").slice(0, 23);
}

function converterDataHoraParaIso(valorMysql: string): string {
  if (valorMysql.includes("T")) return valorMysql;
  return `${valorMysql.replace(" ", "T")}Z`;
}

function mapearUsuario(linha: UsuarioLinha): Usuario {
  return { ...linha, criadoEm: converterDataHoraParaIso(linha.criadoEm) };
}

function mapearDespesa(linha: DespesaLinha): Despesa {
  return { ...linha, valor: Number(linha.valor) };
}

export async function verificarConexao(): Promise<void> {
  const conexao = await pool.getConnection();
  conexao.release();
}

/* ---------- Usuários ---------- */

export async function buscarUsuarioPorEmail(email: string): Promise<Usuario | undefined> {
  const emailNormalizado = email.trim().toLowerCase();
  const [linhas] = await pool.execute<UsuarioLinha[]>(
    "SELECT id, nomeCompleto, email, telefone, cpf, senhaHash, criadoEm FROM usuarios WHERE email = ? LIMIT 1",
    [emailNormalizado],
  );
  return linhas[0] ? mapearUsuario(linhas[0]) : undefined;
}

export async function buscarUsuarioPorCpf(cpf: string): Promise<Usuario | undefined> {
  const [linhas] = await pool.execute<UsuarioLinha[]>(
    "SELECT id, nomeCompleto, email, telefone, cpf, senhaHash, criadoEm FROM usuarios WHERE cpf = ? LIMIT 1",
    [cpf],
  );
  return linhas[0] ? mapearUsuario(linhas[0]) : undefined;
}

export async function buscarUsuarioPorId(idUsuario: string): Promise<Usuario | undefined> {
  const [linhas] = await pool.execute<UsuarioLinha[]>(
    "SELECT id, nomeCompleto, email, telefone, cpf, senhaHash, criadoEm FROM usuarios WHERE id = ? LIMIT 1",
    [idUsuario],
  );
  return linhas[0] ? mapearUsuario(linhas[0]) : undefined;
}

export async function atualizarPerfilUsuario(
  idUsuario: string,
  dados: Pick<Usuario, "nomeCompleto" | "email" | "telefone">,
): Promise<Usuario | undefined> {
  await pool.execute(
    "UPDATE usuarios SET nomeCompleto = ?, email = ?, telefone = ? WHERE id = ?",
    [dados.nomeCompleto.trim(), dados.email.trim().toLowerCase(), dados.telefone, idUsuario],
  );
  return buscarUsuarioPorId(idUsuario);
}

export async function inserirUsuario(
  dadosUsuario: Omit<Usuario, "id" | "criadoEm">,
): Promise<Usuario> {
  const novoUsuario: Usuario = {
    ...dadosUsuario,
    email: dadosUsuario.email.trim().toLowerCase(),
    id: randomUUID(),
    criadoEm: new Date().toISOString(),
  };

  await pool.execute(
    "INSERT INTO usuarios (id, nomeCompleto, email, telefone, cpf, senhaHash, criadoEm) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      novoUsuario.id,
      novoUsuario.nomeCompleto,
      novoUsuario.email,
      novoUsuario.telefone,
      novoUsuario.cpf,
      novoUsuario.senhaHash,
      converterDataHoraParaMysql(novoUsuario.criadoEm),
    ],
  );

  return novoUsuario;
}

/* ---------- Despesas ---------- */

export async function listarDespesasDoUsuario(idUsuario: string): Promise<Despesa[]> {
  const [linhas] = await pool.execute<DespesaLinha[]>(
    "SELECT id, usuarioId, titulo, valor, categoria, DATE_FORMAT(data, '%Y-%m-%d') AS data FROM despesas WHERE usuarioId = ? ORDER BY data DESC, id DESC",
    [idUsuario],
  );
  return linhas.map(mapearDespesa);
}

export async function inserirDespesa(idUsuario: string, dadosDespesa: DadosDespesa): Promise<Despesa> {
  const novaDespesa: Despesa = {
    id: randomUUID(),
    usuarioId: idUsuario,
    titulo: dadosDespesa.titulo.trim(),
    valor: dadosDespesa.valor,
    categoria: dadosDespesa.categoria,
    data: dadosDespesa.data,
  };

  await pool.execute(
    "INSERT INTO despesas (id, usuarioId, titulo, valor, categoria, data) VALUES (?, ?, ?, ?, ?, ?)",
    [novaDespesa.id, novaDespesa.usuarioId, novaDespesa.titulo, novaDespesa.valor, novaDespesa.categoria, novaDespesa.data],
  );

  return novaDespesa;
}

export async function atualizarDespesa(
  idUsuario: string,
  idDespesa: string,
  dadosDespesa: DadosDespesa,
): Promise<Despesa | null> {
  const [resultado] = await pool.execute<ResultSetHeader>(
    "UPDATE despesas SET titulo = ?, valor = ?, categoria = ?, data = ? WHERE id = ? AND usuarioId = ?",
    [dadosDespesa.titulo.trim(), dadosDespesa.valor, dadosDespesa.categoria, dadosDespesa.data, idDespesa, idUsuario],
  );

  const alteradas = resultado.affectedRows;
  if (alteradas === 0) {
    const [linhas] = await pool.execute<DespesaLinha[]>(
      "SELECT id, usuarioId, titulo, valor, categoria, DATE_FORMAT(data, '%Y-%m-%d') AS data FROM despesas WHERE id = ? AND usuarioId = ? LIMIT 1",
      [idDespesa, idUsuario],
    );
    if (!linhas[0]) return null;
  }

  return {
    id: idDespesa,
    usuarioId: idUsuario,
    titulo: dadosDespesa.titulo.trim(),
    valor: dadosDespesa.valor,
    categoria: dadosDespesa.categoria,
    data: dadosDespesa.data,
  };
}

export async function removerDespesa(idUsuario: string, idDespesa: string): Promise<boolean> {
  const [resultado] = await pool.execute<ResultSetHeader>(
    "DELETE FROM despesas WHERE id = ? AND usuarioId = ?",
    [idDespesa, idUsuario],
  );
  return resultado.affectedRows > 0;
}
