import express from 'express';
import { AccountController } from '../controllers/AccountController.js';

export function createAccountRoutes(connection) {
    const router = express.Router();
    const account = new AccountController(connection);

    router.get('/cuenta', account.show);
    router.post('/cuenta/entrar', account.login);
    router.post('/cuenta/salir', account.logout);
    router.post('/cuenta/modo', account.setMode);
    router.post('/cuenta/password', account.changePassword);

    return router;
}
