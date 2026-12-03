import { Router } from "express";
import type { Request, Response } from "express";
import type { DadosCadastro, RespostaErro, RespostaLogin, Usuario, UsuarioPublico } from "../src/types.ts";
import { manterApenasDigitos, validarCadastro } from "../src/validacoes.ts";
import { atualizarPerfilUsuario, buscarUsuarioPorCpf, buscarUsuarioPorEmail, buscarUsuarioPorId, inserirUsuario } from "./banco.ts";
import { conferirSenha, exigirAutenticacao, gerarHashSenha, gerarToken } from "./autenticacao.ts";

export const rotasAutenticacao: Router = Router();

function removerSenha(usuario: Usuario): UsuarioPublico {
  const { senhaHash: _senhaHash, ...usuarioPublico } = usuario;
  return usuarioPublico;
}

function lerTexto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

rotasAutenticacao.post("/cadastro", async (requisicao: Request, resposta: Response<UsuarioPublico | RespostaErro>) => {
  const corpo = (requisicao.body ?? {}) as Record<string, unknown>;
  const dadosCadastro: DadosCadastro = {
    nomeCompleto: lerTexto(corpo.nomeCompleto).trim(),
    email: lerTexto(corpo.email).trim().toLowerCase(),
    telefone: manterApenasDigitos(lerTexto(corpo.telefone)),
    cpf: manterApenasDigitos(lerTexto(corpo.cpf)),
    senha: lerTexto(corpo.senha),
  };

  const mensagemErro = validarCadastro(dadosCadastro);
  if (mensagemErro !== null) {
    resposta.status(400).json({ mensagem: mensagemErro });
    return;
  }
  if (await buscarUsuarioPorEmail(dadosCadastro.email)) {
    resposta.status(409).json({ mensagem: "Já existe uma conta com este e-mail." });
    return;
  }
  if (await buscarUsuarioPorCpf(dadosCadastro.cpf)) {
    resposta.status(409).json({ mensagem: "Já existe uma conta com este CPF." });
    return;
  }

  const usuarioCriado = await inserirUsuario({
    nomeCompleto: dadosCadastro.nomeCompleto,
    email: dadosCadastro.email,
    telefone: dadosCadastro.telefone,
    cpf: dadosCadastro.cpf,
    senhaHash: gerarHashSenha(dadosCadastro.senha),
  });
  resposta.status(201).json(removerSenha(usuarioCriado));
});

rotasAutenticacao.post("/login", async (requisicao: Request, resposta: Response<RespostaLogin | RespostaErro>) => {
  const corpo = (requisicao.body ?? {}) as Record<string, unknown>;
  const emailInformado = lerTexto(corpo.email);
  const senhaInformada = lerTexto(corpo.senha);
  const usuario = await buscarUsuarioPorEmail(emailInformado);

  if (!usuario || !conferirSenha(senhaInformada, usuario.senhaHash)) {
    resposta.status(401).json({ mensagem: "E-mail ou senha inválidos." });
    return;
  }
  const token = gerarToken({ usuarioId: usuario.id, email: usuario.email });
  resposta.json({ token, usuario: removerSenha(usuario) });
});

rotasAutenticacao.get("/eu", exigirAutenticacao, async (_requisicao: Request, resposta: Response<UsuarioPublico | RespostaErro>) => {
  const usuario = await buscarUsuarioPorId(resposta.locals.usuarioId);
  if (!usuario) {
    resposta.status(401).json({ mensagem: "Usuário não encontrado. Faça login novamente." });
    return;
  }
  resposta.json(removerSenha(usuario));
});

/* PATCH /api/auth/perfil — atualiza nome, e-mail e telefone da conta logada. */
rotasAutenticacao.patch(
  "/perfil",
  exigirAutenticacao,
  async (requisicao: Request, resposta: Response<UsuarioPublico | RespostaErro>) => {
    const corpo = (requisicao.body ?? {}) as Record<string, unknown>;
    const nomeCompleto = typeof corpo.nomeCompleto === "string" ? corpo.nomeCompleto.trim() : "";
    const email = typeof corpo.email === "string" ? corpo.email.trim().toLowerCase() : "";
    const telefone = manterApenasDigitos(typeof corpo.telefone === "string" ? corpo.telefone : "");

    if (nomeCompleto.length < 3 || nomeCompleto.length > 120) {
      resposta.status(400).json({ mensagem: "Informe um nome entre 3 e 120 caracteres." });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      resposta.status(400).json({ mensagem: "Informe um e-mail válido." });
      return;
    }
    if (telefone.length < 10 || telefone.length > 13) {
      resposta.status(400).json({ mensagem: "Informe um telefone válido com DDD." });
      return;
    }

    const idUsuario = resposta.locals.usuarioId as string;
    const usuarioAtual = await buscarUsuarioPorId(idUsuario);
    if (!usuarioAtual) {
      resposta.status(404).json({ mensagem: "Usuário não encontrado." });
      return;
    }

    const usuarioComEmail = await buscarUsuarioPorEmail(email);
    if (usuarioComEmail && usuarioComEmail.id !== idUsuario) {
      resposta.status(409).json({ mensagem: "Este e-mail já está sendo usado por outra conta." });
      return;
    }

    const usuarioAtualizado = await atualizarPerfilUsuario(idUsuario, { nomeCompleto, email, telefone });
    if (!usuarioAtualizado) {
      resposta.status(404).json({ mensagem: "Usuário não encontrado." });
      return;
    }
    resposta.json(removerSenha(usuarioAtualizado));
  },
);
