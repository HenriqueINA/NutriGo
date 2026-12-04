# Prompt inicial
Boas, quero fazer uma aplicação de nutricionismo que futuramente será uma aplicação móvel. Basicamente a aplicação vai ter sistema de login, onde vai ter opção de criar conta e entrar na conta, ao criar conta vai pedir nome de utilizador, email e uma palavra-passe segura. Depois na parte de entrar vai pedir o email e a palavra-passe. Também quero que tenha recuperação de conta onde o utilizador ponha o email e mande uma verificação para o email.
Na parte da aplicação em si, resumidamente vai escanear a comida que tenha no prato (vai pedir acesso à câmera primeiro) e a IA vai reconhecer os ingredientes que tenha na foto e vai lista-los e perguntar ao utilizador se são aqueles. Depois tbm vai ter uma página onde vai ter outra vez uma IA que vai servir de ajuda para o utilizador, como: pedir um plano (se quer engordar ou emagrecer), e outras ajudas relacionadas com a comida. Depois vai ter mais uma página onde vai ter os planos do utlizador, isto relaciona-se com a IA da página anterior pq pedindo à IA para fazer um plano, vai ter uma opção de guardar esse plano. Por último vai ter uma página onde vai ter as definições da conta, tanto como tema (claro ou escuro), e outras definições que vou deixar-te escolher. Depois se te lembrares de fazer mais alguma coisa para que a aplicação fique bonita agradeço.

# Comando para correr o programa
npm run dev

# Supabase
Password: pZzTPQx1u7DEypO6

# O que já fiz (04/12/2026)
Contas: criar conta, entrar e recuperar a palavra-passe (auth.tsx, reset-password.tsx).
Scanner: tira uma foto ao prato, a IA identifica os ingredientes e o utilizador confirma. A refeição fica guardada na tabela scanned_meals (scanner.tsx, cerca de 650 linhas).
Assistente: um chat com a IA através do /api/nutrition-chat, que pode gerar planos de alimentação (assistente.tsx).
Planos: guardar, listar e apagar planos na tabela meal_plans (planos.tsx).
Definições: perfil e tema claro/escuro (definicoes.tsx).